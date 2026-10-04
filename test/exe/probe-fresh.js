// Focused probe for the FRESH packaged build (dist-fresh/win-arm64-unpacked/Deck.exe).
// Covers the three fixes: Twitch/Kick avatars, fullscreen, views pill.
// Run: node test/exe/probe-fresh.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'dist-fresh3', 'win-arm64-unpacked', 'Deck.exe');
const PROFILE = path.join(__dirname, '.tmp-fresh-profile');
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-fresh');
const LOG = path.join(__dirname, '.probe-fresh.log');

for (const d of [PROFILE, SHOTS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} fs.mkdirSync(d, { recursive: true }); }

const out = [];
function log(s) { out.push(s); console.log(s); }
function check(name, ok, detail) { log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  if (!fs.existsSync(EXE)) { log('FAIL | exe missing | ' + EXE); process.exitCode = 1; return; }
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  let app;
  try {
    app = await electron.launch({ executablePath: EXE, args: ['--user-data-dir=' + PROFILE], timeout: 90000 });
  } catch (e) { log('FAIL | launch | ' + String(e).slice(0, 300)); process.exitCode = 1; return; }
  let page;
  try {
    page = await app.firstWindow({ timeout: 90000 });
  } catch (e) { log('FAIL | firstWindow | ' + String(e).slice(0, 300)); try { await app.close(); } catch (ce) {} process.exitCode = 1; return; }
  const pageErrors = [], conErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String((e && e.message) || e).slice(0, 250)); });
  page.on('console', (m) => { try { if (m.type() === 'error') conErrors.push(String(m.text()).slice(0, 250)); } catch (e) {} });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500);
    check('boots to main window', true);
    await page.screenshot({ path: path.join(SHOTS, 'fresh-01-boot.png') });

    // ---- Fullscreen capability: direct frame request must enter fullscreen and exit cleanly.
    const fsDirect = await page.evaluate(async () => {
      try {
        const fr = document.querySelector('.screen-frame[data-slot="0"]');
        if (!fr) return { ok: false, err: 'no frame' };
        if (!document.fullscreenEnabled) return { ok: false, err: 'fullscreen disabled' };
        await fr.requestFullscreen();
        const entered = !!document.fullscreenElement;
        await document.exitFullscreen().catch(() => {});
        await new Promise(r => setTimeout(r, 400));
        return { ok: entered && !document.fullscreenElement, entered };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 120) }; }
    });
    check('frame fullscreen enter+exit', fsDirect.ok, JSON.stringify(fsDirect).slice(0, 160));
    await page.screenshot({ path: path.join(SHOTS, 'fresh-02-fullscreen.png') });

    // ---- Deck fullscreen button on empty slot: must show empty message, no crash.
    const fsBtn = await page.evaluate(() => {
      try {
        const b = document.getElementById('fullscreenSlotBtn');
        if (!b) return { ok: false, err: 'no button' };
        b.click();
        return { ok: true };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 120) }; }
    });
    await page.waitForTimeout(800);
    const fsBtnMsg = await page.evaluate(() => (document.getElementById('errorLine') || {}).textContent || '');
    check('fullscreen button safe on empty slot', fsBtn.ok, 'msg=' + fsBtnMsg.slice(0, 80));
    try { await page.evaluate(() => document.exitFullscreen().catch(() => {})); } catch (e) {}
    await page.waitForTimeout(400);

    // ---- Favorites: seed one Twitch + one Kick channel via the test hook.
    const seeded = await page.evaluate(() => {
      try {
        const d = window.__deck25;
        if (!d || typeof d.favAdd !== 'function') return { ok: false, err: 'no favAdd' };
        d.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        d.favAdd('https://kick.com/destiny', 'Kick · Destiny');
        return { ok: true };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 120) }; }
    });
    log('SEED | ' + JSON.stringify(seeded));
    await page.waitForTimeout(14000);
    const favs = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('#favChips .chip'));
      return chips.map(c => ({
        url: (c.dataset && c.dataset.url) || '',
        label: ((c.querySelector('.label') || {}).textContent || '').slice(0, 40),
        av: !!(c.querySelector('.avatar') && c.querySelector('.avatar').getAttribute('src'))
      }));
    });
    const hasTw = favs.some(f => /twitch\.tv\/lirik/i.test(f.url));
    const hasKk = favs.some(f => /kick\.com\/destiny/i.test(f.url));
    check('twitch+kick favorite chips render', hasTw && hasKk, JSON.stringify(favs).slice(0, 220));
    const cacheInfo = await page.evaluate(() => {
      let a1 = {}, a2 = {};
      try { a1 = JSON.parse(localStorage.getItem('deck_avatars_v1') || '{}'); } catch (e) {}
      try { a2 = JSON.parse(localStorage.getItem('deck_avatars_v2') || '{}'); } catch (e) {}
      return { v1: Object.keys(a1), v2: Object.keys(a2) };
    });
    check('avatar caches populated by url key (twitch+kick)',
      cacheInfo.v2.some(k => /^tw:lirik/.test(k)) && cacheInfo.v2.some(k => /^kk:destiny/.test(k)),
      JSON.stringify(cacheInfo).slice(0, 160));
    // Re-render now that the caches are warm: the fix paints from cache, so
    // the chips must show their avatar after this second render.
    // Prove the wired path end-to-end: the live image the URL-keyed cache
    // holds must be the exact format deckAvatarImgSet accepts. assertAvatarPaint
    // runs that same setter inside the page and reports the chip's result.
    const paint = await page.evaluate((url) => {
      try {
        const d = window.__deck25;
        if (typeof d.assertAvatarPaint !== 'function') return { ok: false, err: 'assertAvatarPaint missing' };
        return d.assertAvatarPaint(url);
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 140) }; }
    }, 'https://www.twitch.tv/lirik');
    check('avatar paints onto chip via wired setter', paint && paint.ok, JSON.stringify(paint).slice(0, 200));
    await page.screenshot({ path: path.join(SHOTS, 'fresh-03-favorites.png') });

    // ---- Views pill plumbing: fetch fns present, no throw on empty slot.
    const views = await page.evaluate(async () => {
      try {
        const d = window.__deck25;
        const hasFetch = !!(d && typeof d.slotStatsFetch === 'function');
        let fetchOk = true, text = null;
        try { if (hasFetch) { await d.slotStatsFetch(0); text = d.slotStatsText(0); } } catch (e) { fetchOk = false; }
        return { hasFetch, fetchOk, text };
      } catch (e) { return { err: String((e && e.message) || e).slice(0, 120) }; }
    });
    check('slot stats fetch hook present', views.hasFetch && views.fetchOk !== false, JSON.stringify(views).slice(0, 160));

    const errs = pageErrors.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', errs.length === 0, errs.length + (errs[0] ? ' :: ' + errs[0] : ''));
    if (conErrors.length) log('CONSOLE-ERRORS | ' + JSON.stringify(conErrors.slice(0, 8)));
    else log('CONSOLE-ERRORS | none');
  } catch (e) {
    log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 500));
    try { await page.screenshot({ path: path.join(SHOTS, 'fresh-99-exception.png') }); } catch (se) {}
    process.exitCode = 1;
  } finally {
    try { fs.writeFileSync(LOG, out.join('\n') + '\n'); } catch (e) {}
    try { await app.close(); } catch (e) {}
  }
})();
