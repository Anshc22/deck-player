// Badge icons instead of SUBSCRIBER/MODERATOR text. Offline + screenshot.
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-badge'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'badge'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 200) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 900, height: 700 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);

  const sub = await D(() => window.__deck25.badgeIcon('SUBSCRIBER'));
  check('SUBSCRIBER → purple star svg', sub && sub.indexOf('<svg') >= 0 && /#a970ff/.test(sub) && /title="Subscriber"/.test(sub), String(sub && sub.slice(0, 120)));
  const mod = await D(() => window.__deck25.badgeIcon('moderator'));
  check('moderator → green shield', mod && /#34d17b/.test(mod) && /title="Moderator"/.test(mod));
  check('VIP → pink diamond', await D(() => { const h = window.__deck25.badgeIcon('VIP'); return h && /#e0059b/.test(h); }));
  check('broadcaster set → red crown', await D(() => { const h = window.__deck25.badgeIcon('broadcaster'); return h && /#e91916/.test(h); }));
  check('sub-gifter → gift', await D(() => { const h = window.__deck25.badgeIcon('sub-gifter'); return h && /Gift/.test(h); }));
  check('HypeTrain → flame', await D(() => { const h = window.__deck25.badgeIcon('HypeTrain'); return h && /Hype/.test(h); }));
  check('anonymous-cheerer → cheer', await D(() => { const h = window.__deck25.badgeIcon('anonymous-cheerer'); return h && /Cheer/.test(h); }));
  check('unknown badge → null (text pill kept)', await D(() => window.__deck25.badgeIcon('elf-lord-99')) === null);

  const row1 = await D(() => window.__deck25.richMsg({ user: 'Spiero', text: 'sue me', t: 60, badges: [{ pill: 'SUBSCRIBER', name: 'subscriber' }] }, 0));
  check('Kick-style pill renders icon, no text', row1.indexOf('vbd-ico') >= 0 && row1.indexOf('>SUBSCRIBER<') < 0, row1.slice(0, 160));
  const row2 = await D(() => window.__deck25.richMsg({ user: 'Eagle', text: 'hi', t: 61, badges: [{ set: 'moderator' }] }, 0));
  check('Twitch set fallback renders icon, no MOD text', row2.indexOf('vbd-ico') >= 0 && row2.indexOf('>MOD<') < 0, row2.slice(0, 160));
  const row3 = await D(() => window.__deck25.richMsg({ user: 'Zed', text: 'yo', t: 62, badges: [{ pill: 'ELF-LORD', name: 'elf' }] }, 0));
  check('Unknown badge keeps readable text pill', row3.indexOf('vbd-pill') >= 0 && row3.indexOf('ELF-LORD') >= 0);

  // Visual: a scratch chat column with mixed badges.
  await D(() => {
    const box = document.createElement('div');
    box.id = 'qaBadges';
    box.style.cssText = 'position:fixed;left:20px;top:60px;width:340px;background:#14161c;padding:10px;z-index:99999;font-size:13px;';
    const R = window.__deck25.richMsg;
    box.innerHTML = '<div class="vc-row">' + R({ user: 'Spiero', text: 'sue me', t: 60, badges: [{ pill: 'SUBSCRIBER', name: 'subscriber' }] }, 0) + '</div>' +
      '<div class="vc-row">' + R({ user: 'Eagle', text: 'sure thing', t: 61, badges: [{ set: 'moderator' }, { pill: 'SUBSCRIBER', name: 'subscriber' }] }, 0) + '</div>' +
      '<div class="vc-row">' + R({ user: 'Vip_1', text: 'hello chat', t: 62, badges: [{ set: 'vip' }, { set: 'founder' }] }, 0) + '</div>' +
      '<div class="vc-row">' + R({ user: 'Streamer', text: 'welcome all', t: 63, badges: [{ set: 'broadcaster' }, { set: 'partner' }] }, 0) + '</div>' +
      '<div class="vc-row">' + R({ user: 'Gifty', text: 'have fun', t: 64, badges: [{ set: 'sub-gifter' }, { set: 'bits' }, { set: 'hype-train' }] }, 0) + '</div>';
    document.body.appendChild(box);
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'badge-icons.png') });
  await D(() => { const b = document.getElementById('qaBadges'); if (b) b.remove(); });

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' // '));
  const failed = results.filter(r => !r).length;
  console.log('\nBADGE: ' + (results.length - failed) + '/' + results.length + ' passed');
  await app.close();
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('QA CRASH:', e); process.exit(2); });
