// Verifies the favorites inspector dock:
// - dock exists with hint, fav chips carry no hover-tip attributes
// - hovering a chip paints the dock (250ms intent), no floating card appears
// - sweeping across chips leaves no bubble behind
// Run: node test/exe/probe-inspector.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-inspector-profile');
const EXE = process.env.DECK_EXE || path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const DEV = EXE.endsWith('electron.exe');
const ARGS = DEV ? [PROJECT, '--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE];
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const SHOTS = path.join(PROJECT, 'test', 'output', 'shots-inspector');
try { fs.rmSync(SHOTS, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(SHOTS, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE;
  process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: EXE, args: ARGS, timeout: 90000 });
  const page = await app.firstWindow({ timeout: 90000 });
  const pageErrors = [];
  page.on('pageerror', (e) => { pageErrors.push(String((e && e.message) || e).slice(0, 200)); });
  try {
    await page.waitForSelector('#pinToggle', { timeout: 60000 });
    await page.waitForTimeout(2500);
    const seeded = await page.evaluate(() => {
      try {
        const d = window.__deck25;
        if (!d || typeof d.favAdd !== 'function') return { ok: false };
        d.favAdd('https://www.twitch.tv/lirik', 'Twitch · lirik');
        d.favAdd('https://kick.com/destiny', 'Kick · Destiny');
        d.favAdd('https://www.youtube.com/@LinusTechTips', 'YouTube · LinusTechTips');
        for (let i = 0; i < 80; i++) d.favAdd('https://www.twitch.tv/channel' + i, 'Twitch · channel' + i);
        // Tall-page filler: no network (unresolvable host), just chip rows.
        for (let i = 0; i < 150; i++) d.favAdd('https://example.com/vod/' + i, 'VOD · clip' + i);
        return { ok: true };
      } catch (e) { return { ok: false, err: String((e && e.message) || e).slice(0, 100) }; }
    });
    console.log('SEED | ' + JSON.stringify(seeded));
    await page.waitForTimeout(3000);
    const dock = await page.evaluate(() => {
      const d = document.getElementById('favInspector');
      return d ? { ok: true, hint: (d.textContent || '').slice(0, 80) } : { ok: false };
    });
    check('inspector dock exists with hint', dock.ok, dock.hint);
    const tips = await page.evaluate(() => {
      const chips = Array.from(document.querySelectorAll('#favChips .chip'));
      const withTip = chips.filter(c => c.hasAttribute('data-tip') || c.hasAttribute('data-tip-url') || c.hasAttribute('title')).length;
      return { total: chips.length, withTip };
    });
    check('fav chips carry no hover-tip attributes', tips.total > 0 && tips.withTip === 0, tips.withTip + '/' + tips.total + ' have tips');
    // Hover the first visible chip with intent (real input path).
    const cbox = await page.evaluate(() => {
      try {
        const chips = Array.from(document.querySelectorAll('#favChips .chip'));
        for (const c of chips) {
          const r = c.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            c.scrollIntoView({ block: 'center' });
            const r2 = c.getBoundingClientRect();
            return { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2, url: c.dataset.url };
          }
        }
        return null;
      } catch (e) { return null; }
    });
    if (!cbox) { console.log('FAIL | no visible fav chip'); process.exitCode = 1; }
    else {
      await page.waitForTimeout(300);
      await page.mouse.move(cbox.x, cbox.y, { steps: 5 });
    }
    const hoverDbg = await page.evaluate(() => {
      try {
        const chip = document.querySelector('#favChips .chip');
        if (!chip) return { err: 'no chip' };
        return { url: chip.dataset.url };
      } catch (e) { return { err: String(e).slice(0, 100) }; }
    });
    console.log('HOVER-TARGET | ' + JSON.stringify(hoverDbg));
    await page.waitForTimeout(700);
    const painted = await page.evaluate(() => {
      const d = document.getElementById('favInspector');
      const b = d ? d.querySelector('.fi-main b') : null;
      const btns = d ? d.querySelectorAll('.fi-btns button').length : 0;
      return { name: b ? b.textContent.slice(0, 40) : '', btns, av: !!(d && d.querySelector('.fi-av')) };
    });
    check('hover paints inspector with actions', !!painted.name && painted.btns === 3, JSON.stringify(painted).slice(0, 120));
    const bubbleDuring = await page.evaluate(() => {
      const t = document.getElementById('deckFloatTip');
      return t ? t.classList.contains('show') : false;
    });
    check('no floating card while hovering fav chip', !bubbleDuring, 'bubble.show=' + bubbleDuring);
    await page.evaluate(() => { try { document.getElementById('favInspector').scrollIntoView({ block: 'nearest' }); } catch (e) {} });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'inspector-01-dock.png') });
    // Sweep across several chips fast: no bubble may appear.
    const chips = await page.$$('#favChips .chip');
    for (let i = 0; i < Math.min(8, chips.length); i++) {
      const b = await chips[i].boundingBox();
      if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 2 });
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(400);
    const bubbleAfter = await page.evaluate(() => {
      const t = document.getElementById('deckFloatTip');
      return t ? t.classList.contains('show') : false;
    });
    check('sweeping across chips opens no bubble', !bubbleAfter, 'bubble.show=' + bubbleAfter);
    const errs = pageErrors.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', errs.length === 0, errs.length + (errs[0] ? ' :: ' + errs[0] : ''));
    // Sticky check: the reel scrolls inside #library (overflow:auto), so
    // scroll THAT container deep; dock top must clamp near top:8 while
    // chips below keep moving underneath it.
    const stick = await page.evaluate(() => {
      try {
        const d = document.getElementById('favInspector');
        const lib = document.getElementById('library');
        const chips = Array.from(document.querySelectorAll('#favChips .chip'));
        if (!d || !lib || !chips.length) return { ok: false, err: 'missing' };
        const deep = chips[chips.length - 1];
        const snap = () => ({ dock: Math.round(d.getBoundingClientRect().top), lib: Math.round(lib.getBoundingClientRect().top), deep: Math.round(deep.getBoundingClientRect().top), st: lib.scrollTop, max: lib.scrollHeight - lib.clientHeight });
        const a = snap();
        lib.scrollTop = lib.scrollHeight;
        const b = snap();
        return { ok: true, a, b };
      } catch (e) { return { ok: false, err: String(e).slice(0, 80) }; }
    });
    console.log('STICK | ' + JSON.stringify(stick));
    // Pinned = dock sits at the library panel's visible top (plus its own
    // top offset and the panel's padding/border), instead of scrolling away
    // with the reel, after a deep scroll.
    const stuck = stick.ok && stick.b.st > 200 && (stick.b.dock - stick.b.lib) >= 0 && (stick.b.dock - stick.b.lib) <= 32 && stick.b.dock < stick.a.dock + (stick.b.st - stick.a.st) - 500;
    check('dock stays pinned while reel scrolls', stuck, stick.ok ? ('dock ' + stick.a.dock + '->' + stick.b.dock + ' vs panel-top+8=' + (stick.b.lib + 8) + ' scroll ' + stick.a.st + '->' + stick.b.st) : stick.err);
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
