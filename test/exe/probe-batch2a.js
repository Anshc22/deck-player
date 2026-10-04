// Batch-2a: fav sort control, VOD default+remember, mixer collapse,
// spotify bar removal, AI transcript sampler.
// Run: node test/exe/probe-batch2a.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PROFILE = path.join(__dirname, '.tmp-batch2a-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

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
    // Fav sort: seed out of order, expect A-Z + persisted choice.
    await page.evaluate(() => {
      try {
        const d = window.__deck25;
        d.favAdd('https://www.twitch.tv/zulu', 'Twitch · zulu');
        d.favAdd('https://www.twitch.tv/alpha', 'Twitch · alpha');
        d.favAdd('https://kick.com/mid', 'Kick · mid');
      } catch (e) {}
    });
    await page.waitForTimeout(2000);
    const sort = await page.evaluate(() => {
      const sel = document.getElementById('favSort');
      const labels = Array.from(document.querySelectorAll('#favChips .chip .label')).map(l => l.textContent);
      return { present: !!sel, val: sel ? sel.value : null, labels };
    });
    check('fav sort defaults A-Z (within groups)', sort.present && sort.val === 'az' && sort.labels[0] === 'Twitch · alpha' && sort.labels[1] === 'Twitch · zulu' && sort.labels[2] === 'Kick · mid', JSON.stringify(sort.labels));
    await page.evaluate(() => {
      try {
        const sel = document.getElementById('favSort');
        sel.value = 'views';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (e) {}
    });
    await page.waitForTimeout(800);
    const persisted = await page.evaluate(() => { try { return localStorage.getItem('deck_fav_sort'); } catch (e) { return null; } });
    check('fav sort choice persists', persisted === 'views', String(persisted));
    // VOD browser: default = all channels aggregate.
    await page.evaluate(() => { try { document.getElementById('vodBrowserBtn').click(); } catch (e) {} });
    await page.waitForTimeout(5000);
    const vb0 = await page.evaluate(() => { try { return window.__deck25.vbVisible(); } catch (e) { return { err: 1 }; } });
    check('VOD opens on all-channels aggregate', vb0.platform === 'all', 'platform=' + vb0.platform);
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'batch-vod-all.png') });
    // Double-click a pick => single-channel view; prefs must remember it.
    const picked = await page.evaluate(() => {
      try {
        const picks = Array.from(document.querySelectorAll('.vb-pick:not(.vb-pick-all)'));
        if (!picks.length) return { none: true };
        picks[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        return { ok: true };
      } catch (e) { return { err: 1 }; }
    });
    await page.waitForTimeout(4000);
    const vb1 = await page.evaluate(() => {
      try {
        const v = window.__deck25.vbVisible();
        const prefs = JSON.parse(localStorage.getItem('deck_vb_prefs_v1') || '{}');
        return { plat: v.platform, prefs };
      } catch (e) { return {}; }
    });
    console.log('VB-PICK | ' + JSON.stringify({ picked, plat: vb1.plat, prefs: vb1.prefs }));
    check('VOD remembers chosen section', vb1.plat !== 'all' && vb1.prefs && vb1.prefs.platform === vb1.plat, 'platform=' + vb1.plat);
    // Mixer: master pro collapsed by default, expands on click.
    await page.evaluate(() => { try { document.getElementById('mixerToggle').click(); } catch (e) {} });
    await page.waitForTimeout(1500);
    const mix = await page.evaluate(() => {
      try {
        const box = document.getElementById('mixPro');
        if (!box) return { none: true };
        return { open: box.classList.contains('open'), head: !!box.querySelector('.mix-pro-head') };
      } catch (e) { return { err: 1 }; }
    });
    check('mixer master collapsed by default', mix.open === false && mix.head === true, JSON.stringify(mix));
    await page.evaluate(() => { try { document.querySelector('#mixPro .mix-pro-head').click(); } catch (e) {} });
    await page.waitForTimeout(500);
    const mix2 = await page.evaluate(() => { try { return document.getElementById('mixPro').classList.contains('open'); } catch (e) { return 'err'; } });
    check('mixer master expands on click', mix2 === true, String(mix2));
    // Spotify toolbar gone.
    const sp = await page.evaluate(() => {
      try {
        const bar = document.getElementById('spBar');
        return { barGone: !bar || getComputedStyle(bar).display === 'none', toggleGone: !document.getElementById('spRemoteToggle') };
      } catch (e) { return { err: 1 }; }
    });
    check('spotify toolbar removed', sp.barGone && sp.toggleGone, JSON.stringify(sp));
    // AI sampler spans full duration.
    const samp = await page.evaluate(() => {
      try {
        const segs = [];
        for (let t = 0; t <= 7200; t += 30) segs.push({ t, text: 'line at ' + t });
        const r = window.__deck25.aiSampleTest(segs, 15000);
        return { dur: r.dur, len: r.text.length, hasHead: /0:00/.test(r.text), hasTail: /2:00:00/.test(r.text), hasMid: /1:00:00/.test(r.text) };
      } catch (e) { return { err: String(e).slice(0, 80) }; }
    });
    check('AI sampler covers whole video', samp.dur === 7200 && samp.hasHead && samp.hasTail && samp.hasMid, JSON.stringify(samp));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
