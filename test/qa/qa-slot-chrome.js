// qa-slot-chrome: silent mixer mute (no reload), Drops/viewers pills, mixer tips.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-slotchrome'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  const errors = [];
  page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errors.push('pageerror: ' + e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  await page.setViewportSize({ width: 640, height: 900 }); await page.waitForTimeout(300);

  // 1. bridge exists; unknown channel resolves cleanly with zero frames
  ok('bridge', await D(() => typeof window.deck.setSlotMute === 'function'));
  ok('bridge-empty', await D(async () => {
    const r = await window.deck.setSlotMute({ embed: { kind: 'twitch', channel: 'nope_no_channel_xyz' }, muted: true });
    return r && r.ok === true && r.frames === 0;
  }));
  ok('bridge-bad-input', await D(async () => {
    const r = await window.deck.setSlotMute(null);
    return r && r.ok === true && r.frames === 0;
  }));

  // 2. mixer M on a Twitch live slot: bridge matches the frame, src untouched (no reload)
  const hookNames = await D(() => ['loadSlot', 'slotSrc', 'muteSlot', 'slotPills'].filter(k => typeof (window.__deck25 || {})[k] === 'function'));
  ok('hooks', hookNames.length === 4, JSON.stringify(hookNames));
  ok('slot-loads', await D(() => window.__deck25.loadSlot('https://www.twitch.tv/xqc', 0)));
  await page.waitForTimeout(1500);
  const src0 = await D(() => window.__deck25.slotSrc(0));
  ok('slot-iframe', /^https:\/\/player\.twitch\.tv\/\?channel=xqc/i.test(src0), src0.slice(0, 80));
  // main finds the live frame by channel (proves frame matching end to end)
  ok('bridge-matches-frame', await D(async () => {
    const r = await window.deck.setSlotMute({ embed: { kind: 'twitch', channel: 'xqc' }, muted: true });
    return r && r.ok === true && r.frames >= 1;
  }));
  await D(async () => { await window.deck.setSlotMute({ embed: { kind: 'twitch', channel: 'xqc' }, muted: false }); });
  // mixer mute path: applied flag set, src identical before/after (+settle)
  const m1 = await D(() => window.__deck25.muteSlot(0));
  await page.waitForTimeout(1800);
  const src1 = await D(() => window.__deck25.slotSrc(0));
  ok('mute-applied', m1 === true, JSON.stringify(m1));
  ok('mute-no-reload', src1 === src0, (src1 || '').slice(0, 80));
  const m2 = await D(() => window.__deck25.muteSlot(0));
  await page.waitForTimeout(1200);
  const src2 = await D(() => window.__deck25.slotSrc(0));
  ok('unmute-applied', m2 === false, JSON.stringify(m2));
  ok('unmute-no-reload', src2 === src0);

  // 3. Drops + viewers pills through the real poll mapping (same slot).
  // (The live 1s poll wipes seeded meta when the error page reports none, so
  // paint + assert synchronously in one tick.)
  const metaRes = await D(async () => {
    try {
      const applied = window.__deck25.adApplyMeta(0, { drops: true, viewers: '31.4K' });
      const painted = window.__deck25.paintPills(0);
      const pills = window.__deck25.slotPills(0);
      const shown = pills.some(p => p.indexOf('viewers|') > 0 && p.indexOf('31.4K') >= 0) &&
        pills.some(p => p.indexOf('drops|') > 0 && p.indexOf('Drops') >= 0);
      // meta clears -> mapping repaints -> pills removed
      window.__deck25.adApplyMeta(0, null);
      const pills2 = window.__deck25.slotPills(0);
      const gone = !pills2.some(p => p.indexOf('viewers|') > 0) && !pills2.some(p => p.indexOf('drops|') > 0);
      return { applied: applied === true, painted: painted === true, shown, gone, pills: JSON.stringify(pills).slice(0, 160) };
    } catch (e) { return { err: e.message }; }
  });
  ok('meta-apply', metaRes.applied === true, JSON.stringify(metaRes));
  ok('meta-pills-show', metaRes.shown === true, JSON.stringify(metaRes));
  ok('meta-pills-clear', metaRes.gone === true, JSON.stringify(metaRes));

  // 4. mixer tooltips: single bubble, inside viewport, no native title while shown
  await D(() => { document.getElementById('mixerToggle').click(); });
  await page.waitForTimeout(600);
  for (const [name, sel] of [['eq-label', '#mixPro .mp-t'], ['limiter', '#mixLimiter'], ['master-row', '#mixMasterRow']]) {
    const h = await page.$(sel);
    if (h) { await h.hover({ position: { x: 20, y: 6 } }); await page.waitForTimeout(700); }
    const t = await D((s) => {
      try {
        const tip = document.getElementById('deckFloatTip');
        const r = tip.getBoundingClientRect();
        const el = document.querySelector(s);
        return {
          shown: tip.classList.contains('show'),
          w: Math.round(r.width),
          inView: r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0 && r.bottom <= window.innerHeight + 1,
          noTitle: !el.hasAttribute('title'),
          hasTip: !!el.getAttribute('data-tip'),
          text: (tip.textContent || '').slice(0, 60)
        };
      } catch (e) { return { err: e.message }; }
    }, sel);
    ok('tip-' + name, t.shown && t.w <= 340 && t.inView && t.noTitle && t.hasTip, JSON.stringify(t));
    await D(() => { try { document.getElementById('mixerPanel').dispatchEvent(new MouseEvent('mouseout', { bubbles: true })); } catch (e) {} });
    await page.mouse.move(5, 5); await page.waitForTimeout(400);
  }
  await page.screenshot({ path: 'test/output/slot-chrome.png' });

  ok('no-page-errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  console.log(`\n albeit: ${pass} passed, ${fail} failed`);
  await app.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
