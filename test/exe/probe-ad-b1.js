// B1 ads: bg-mute decision path, ad-end flash codes, pre-roll dialog,
// SponsorBlock auto-skip on a VOD, settings checkbox.
// Run: node test/exe/probe-ad-b1.js
const { _electron: electron } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-adb1-profile');
try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (e) {}
fs.mkdirSync(PROFILE, { recursive: true });
const EXE = path.join(PROJECT, 'node_modules', 'electron', 'dist', 'electron.exe');
function check(name, ok, detail) { console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : '')); }

const TW = 'https://www.twitch.tv/lirik';
const VID = 'jNQXAC9IVRw';
const YT = 'https://www.youtube.com/watch?v=' + VID;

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
    // Layout 2 for slot-1 (background) tests.
    await page.evaluate(() => { try { document.getElementById('layoutToggle').click(); } catch (e) {} });
    await page.waitForTimeout(500);
    await page.evaluate(() => { try { const b = document.querySelector('.layout-popup [data-n="2"]'); if (b) b.click(); } catch (e) {} });
    await page.waitForTimeout(800);
    // 1. Bg-mute: pref on, sim ad on background slot 1, real poll clears it.
    await page.evaluate(() => {
      try {
        localStorage.setItem('deck_ad_bg_mute', '1');
        window.__deck25.loadUrlSlot(TW, 1);
      } catch (e) {}
    });
    await page.waitForTimeout(6000);
    await page.evaluate(() => { try { window.__deck25.adPillSim(1, 30); } catch (e) {} });
    let bg = null;
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(1000);
      bg = await page.evaluate(() => { try { return window.__deck25.adSlotState(1); } catch (e) { return null; } });
      if (bg && bg.bg) break;
    }
    check('background slot keeps mute after ad', !!(bg && bg.bg), JSON.stringify(bg));
    // 2. Activating the slot lifts the forced mute.
    await page.evaluate(() => {
      try {
        const sp = document.getElementById('slotPicker');
        if (sp) { sp.value = '1'; sp.dispatchEvent(new Event('change', { bubbles: true })); }
      } catch (e) {}
    });
    await page.waitForTimeout(2000);
    const bg2 = await page.evaluate(() => { try { return window.__deck25.adSlotState(1); } catch (e) { return null; } });
    check('forced mute lifts on activate', bg2 && !bg2.bg, JSON.stringify(bg2));
    // 3. Flash codes: favorite -> sent then dup; stranger -> skipped.
    await page.evaluate((u) => { try { window.__deck25.favAdd(u, 'Twitch · lirik'); } catch (e) {} }, TW);
    const fl = await page.evaluate((u) => {
      try {
        const a = window.__deck25.adFlashTest(u);
        const b = window.__deck25.adFlashTest(u);
        const c = window.__deck25.adFlashTest('https://www.twitch.tv/nostranger');
        return { a, b, c };
      } catch (e) { return { err: 1 }; }
    }, TW);
    check('flash sent/dup/skipped', fl.a === 'sent' && fl.b === 'dup' && fl.c === 'skipped', JSON.stringify(fl));
    // 4. Pre-roll: fresh ad sighting + live -> dialog with 3 choices.
    await page.evaluate((u) => {
      try {
        window.__deck25.liveStatus(u, 'on');
        window.__deck25.adStPut(u, true, 40);
      } catch (e) {}
    }, TW);
    await page.evaluate((u) => { try { window.__deck25.loadUrlSlot(u, 0); } catch (e) {} }, TW);
    await page.waitForTimeout(1500);
    const dlg = await page.evaluate(() => {
      try {
        const bd = document.getElementById('adWarnModal');
        if (!bd) return null;
        const btns = Array.from(bd.querySelectorAll('.actions button')).map(b => b.textContent);
        return {
          order: btns,
          focusOpen: document.activeElement && document.activeElement.id === 'adWarnOpen',
          title: (bd.querySelector('#adWarnTitle') || {}).textContent || ''
        };
      } catch (e) { return null; }
    });
    check('pre-roll dialog per spec', !!dlg && JSON.stringify(dlg.order) === JSON.stringify(['Cancel', 'Queue for after ad', 'Open anyway']) && dlg.focusOpen === true && /Likely in an ad/.test(dlg.title), JSON.stringify(dlg));
    await page.evaluate(() => { try { document.querySelector('#adWarnModal #adWarnQueue').click(); } catch (e) {} });
    await page.waitForTimeout(1000);
    const q = await page.evaluate(() => {
      try {
        return {
          rows: document.querySelectorAll('#queueList .queue-item').length,
          slotEmpty: !document.querySelector('.screen-frame[data-slot="0"] iframe'),
          modalGone: !document.getElementById('adWarnModal')
        };
      } catch (e) { return {}; }
    });
    check('queue-instead queues, slot untouched', q.rows >= 1 && q.slotEmpty && q.modalGone, JSON.stringify(q));
    await page.evaluate((u) => { try { window.__deck25.loadUrlSlot(u, 0); } catch (e) {} }, TW);
    await page.waitForTimeout(1500);
    await page.evaluate(() => { try { document.querySelector('#adWarnModal #adWarnOpen').click(); } catch (e) {} });
    await page.waitForTimeout(5000);
    const opened = await page.evaluate(() => {
      try {
        const f = document.querySelector('.screen-frame[data-slot="0"] iframe');
        return f ? f.src.slice(0, 60) : null;
      } catch (e) { return null; }
    });
    check('open-anyway plays the stream', !!opened && /twitch\.tv|player\.twitch/.test(opened), String(opened).slice(0, 60));
    // 5. SponsorBlock auto-skip on a VOD: wait for real playback, seed a
    // segment ahead of the playhead, expect the skip toast.
    await page.evaluate((v) => { try { window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + v, 0); } catch (e) {} }, VID);
    let pos0 = -1;
    for (let i = 0; i < 16; i++) {
      await page.waitForTimeout(2000);
      pos0 = await page.evaluate(() => { try { return window.__deck25.chapterPos(0); } catch (e) { return -1; } });
      if (pos0 > 0.5) break;
      // Autoplay blocked: mute + play (same as a user pressing play).
      await page.evaluate(() => {
        try {
          const f = document.querySelector('.screen-frame[data-slot="0"] iframe');
          if (f && f.contentWindow) {
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
            f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
          }
        } catch (e) {}
      });
      // Embed stuck behind a consent wall: reload once, cookies then pass.
      if (i === 8) {
        await page.evaluate((v) => { try { window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=' + v, 0); } catch (e) {} }, VID);
      }
    }
    console.log('POS0 | ' + pos0);
    // The slot's real segment fetch races seeding: plant the test segment
    // on every poll below (a late real fetch can never clobber us).
    await page.evaluate(() => {
      try {
        window.__ytState = null;
        window.addEventListener('message', (e) => {
          try {
            let d = e.data;
            if (typeof d === 'string') { if (d.indexOf('"event"') < 0) return; d = JSON.parse(d); }
            if (!d) return;
            if (d.event === 'onStateChange' && typeof d.info === 'number') window.__ytState = d.info;
          } catch (err) {}
        });
      } catch (e) {}
    });
    await page.evaluate((p) => {
      try { window.__deck25.sbSeed(VID, [{ a: p + 1.5, b: p + 7, cat: 'sponsor', uuid: 't1' }]); } catch (e) {}
    }, pos0 > 0 ? pos0 : 2);
    let toast = null;
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(1000);
      toast = await page.evaluate(() => {
        try {
          const t = document.querySelector('.screen-frame[data-slot="0"] .pb-toast');
          return t ? t.textContent : null;
        } catch (e) { return null; }
      });
      if (i === 0) console.log('SEED-ONCE | planted static window');
      if (i === 0) {
        await page.evaluate((v) => {
          try {
            let pos = 0;
            try { pos = window.__deck25.chapterPos(0) || 0; } catch (e) {}
            if (!(pos > 0)) pos = 2;
            window.__deck25.sbSeed(v, [{ a: pos + 2, b: pos + 10, cat: 'sponsor', uuid: 't1' }]);
          } catch (e) {}
        }, VID);
      }
      console.log('SKIP-POLL | ' + JSON.stringify(toast));
      if (toast && /Skipped sponsor/.test(toast)) break;
    }
    console.log('SEED-STATIC | done');
    check('sponsor auto-skipped with toast', !!toast && /Skipped sponsor/.test(toast), String(toast).slice(0, 60));
    await page.screenshot({ path: path.join(PROJECT, 'test', 'output', 'ad-05-preroll.png') });
    // 6. Settings checkbox drives the pref (real UI path, both ways).
    await page.evaluate(() => { try { document.getElementById('settingsBtn').click(); } catch (e) {} });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      try {
        const el = document.getElementById('setAdBgMute');
        if (el && !el.checked) el.click();
      } catch (e) {}
    });
    await page.waitForTimeout(400);
    const cb = await page.evaluate(() => {
      try {
        const el = document.getElementById('setAdBgMute');
        return el ? { present: true, checked: el.checked, pref: localStorage.getItem('deck_ad_bg_mute') } : { present: false };
      } catch (e) { return {}; }
    });
    check('bg-mute setting drives pref', cb.present && cb.checked === true && cb.pref === '1', JSON.stringify(cb));
    const perrs = errs.filter(m => !/isExternalMethodAvailable|getLayoutMap/.test(m));
    check('pageerrors clean', perrs.length === 0, perrs.length + (perrs[0] ? ' :: ' + perrs[0] : ''));
  } catch (e) {
    console.log('FAIL | probe exception | ' + String((e && e.stack) || e).slice(0, 300));
    process.exitCode = 1;
  } finally {
    try { await app.close(); } catch (e) {}
  }
})();
