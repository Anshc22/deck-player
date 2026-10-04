// Life pack: binge v2, idle auto-pause, per-item full, history full-text,
// density, status colors, tray indicator, notifications v2, playlist import,
// minimized live-pop config, metered/power bridges.
// Usage: node test/qa/qa-life-pack.js   (offline)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-lifepack'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'life-pack'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});

  // ——— Binge v2 + series ———
  check('Binge v2 defaults on', await D(() => window.__deck25.binge2()) === true);
  await D(() => window.__deck25.binge2(false));
  check('…toggles off and back', await D(() => window.__deck25.binge2()) === false && (await D(() => window.__deck25.binge2(true))) === true);
  await D(() => { window.__deck25.skipSet('yt:testchan', 'intro', 0, 85); window.__deck25.skipSet('yt:testchan', 'recap', 720, 810); });
  const sk = await D(() => ({ a: window.__deck25.skipAt('yt:testchan', 30), b: window.__deck25.skipAt('yt:testchan', 750), c: window.__deck25.skipAt('yt:testchan', 90), keys: Object.keys(window.__deck25.skipGet()) }));
  check('Series intro/recap windows hit inside, miss outside', sk.a === 85.5 && sk.b === 810.5 && sk.c === null && sk.keys.includes('yt:testchan'), JSON.stringify(sk));
  await D(() => window.__deck25.skipClear('yt:testchan'));
  check('…clear removes the series', (await D(() => Object.keys(window.__deck25.skipGet()))).includes('yt:testchan') === false);
  const skeys = await D(() => ({ tw: window.__deck25.seriesKeySync('https://www.twitch.tv/xqc'), ki: window.__deck25.seriesKeySync('https://kick.com/xqc') }));
  check('Sync series keys for live channels', skeys.tw === 'tw:xqc' && skeys.ki === 'ki:xqc', JSON.stringify(skeys));
  await D(() => { window.__deck25.seriesPosSave('tw:xqc', { url: 'https://www.twitch.tv/videos/1', t: 100, label: 'X', ts: Date.now() }); });
  const sp = await D(() => window.__deck25.seriesPosList());
  check('Series positions save + list', sp.length === 1 && sp[0].key === 'tw:xqc' && sp[0].t === 100, JSON.stringify(sp));
  await D(() => window.__deck25.seriesPosClear());
  check('…clear empties', (await D(() => window.__deck25.seriesPosList())).length === 0);

  // ——— Idle auto-pause ———
  check('Idle default off (0)', await D(() => window.__deck25.idleCfg()) === 0);
  await D(() => window.__deck25.idleCfg(15));
  check('…set to 15', await D(() => window.__deck25.idleCfg()) === 15);
  await D(() => window.__deck25.idleSetLast(Date.now()));
  check('Fresh input → not due', await D(() => window.__deck25.idleDue()) === false);
  await D(() => window.__deck25.idleSetLast(Date.now() - 20 * 60000));
  check('20 min idle → due', await D(() => window.__deck25.idleDue()) === true);
  check('Pause with empty slots pauses nothing, no errors', await D(() => window.__deck25.idlePauseNow()) === 0);
  await D(() => window.__deck25.idleCfg(0));

  // ——— Per-item full (mute + theater) ———
  const YT = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
  await D((u) => window.__deck25.itemSet(u, { muted: true, theater: true, speed: 1.5 }), YT);
  const mem = await D((u) => window.__deck25.itemMem(u), YT);
  check('Per-item mute + theater + speed stored', mem && mem.muted === true && mem.theater === true && mem.speed === 1.5, JSON.stringify(mem));
  check('Count grows', await D(() => window.__deck25.itemMemCount()) >= 1);

  // ——— History full-text (title + notes) ———
  await D((u) => window.__deck25.watchLog(u, 30, 100, 'Zoo flamingo test'), YT);
  await D((u) => window.__deck25.noteSet(u, 'flamingo abcxyz'), YT);
  const h1 = await D(() => window.__deck25.history({ q: 'flamingo' }));
  check('History finds the entry by title', h1.length === 1 && h1[0].title === 'Zoo flamingo test', JSON.stringify(h1.map(x => x.title)));
  const h2 = await D(() => window.__deck25.history({ q: 'abcxyz' }));
  check('…and by note text', h2.length === 1, JSON.stringify(h2.length));
  const hc = await D(() => window.__deck25.histChat('flamingo'));
  check('Chat-mentions search answers offline (empty logs → ok)', hc && hc.ok === true && Array.isArray(hc.rows), JSON.stringify(hc && hc.rows && hc.rows.length));

  // ——— Density ———
  check('Compact density flips the body class', await D(() => window.__deck25.densitySet('compact')) === true && await D(() => document.body.classList.contains('list-compact')));
  check('…and back', await D(() => window.__deck25.densitySet('comfortable')) === false);

  // ——— Status colors ———
  const sts = await D(() => {
    const x = window.__deck25;
    x.liveSet('https://www.twitch.tv/xqc', 'on');
    x.liveSet('https://www.twitch.tv/quietstreamer', 'off');
    return { live: x.statusOf('https://www.twitch.tv/xqc'), off: x.statusOf('https://www.twitch.tv/quietstreamer'), vod: x.statusOf('https://www.youtube.com/watch?v=jNQXAC9IVRw'), vid: x.statusOf('https://example.com/clip.mp4') };
  });
  check('live / offline / vod / video mapping', sts.live === 'live' && sts.off === 'offline' && sts.vod === 'vod' && sts.vid === 'video', JSON.stringify(sts));
  await D(() => { window.__deck25.favAdd('https://www.twitch.tv/xqc', 'xQc', []); window.__deck25.favAdd('https://www.youtube.com/watch?v=jNQXAC9IVRw', 'Zoo', []); });
  await page.waitForTimeout(500);
  const dots = await D(() => window.__deck25.statusPaint());
  check('Dots painted on chips/queue/dash', dots >= 2, dots);
  await shot('status-dots');

  // ——— Tray + notifications v2 ———
  const tray = await D(() => window.__deck25.trayLive());
  check('Tray live indicator answers', tray && tray.ok === true && tray.count === 1, JSON.stringify(tray));
  check('Tray click opens the live list', await D(() => window.__deck25.openLive()) === true);
  await D(() => window.__deck25.quietSet({ on: true, from: '00:00', to: '23:59' }));
  check('Quiet hours cover the whole day → active', await D(() => window.__deck25.quietActive(new Date())) === true);
  await D(() => window.__deck25.quietSet({ on: false, from: '23:00', to: '07:00' }));
  check('…off → inactive', await D(() => window.__deck25.quietActive(new Date())) === false);
  await D(() => window.__deck25.nchSet('tw:xqc', 'off'));
  check('Per-channel override off', await D(() => window.__deck25.nchGet('tw:xqc')) === 'off');
  await D(() => window.__deck25.nchSet('tw:xqc', 'default'));
  check('…reset to default', await D(() => window.__deck25.nchGet('tw:xqc')) === 'default');

  // ——— Playlist file import ———
  const pl = await D(() => window.__deck25.plImportContent(JSON.stringify({ name: 'LifePackT', items: [{ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'Zoo' }, { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', label: 'Lofi' }] }), 't.deckpl'));
  check('Playlist content imports (2 new)', pl && pl.name === 'LifePackT' && pl.n === 2, JSON.stringify(pl));
  const pl2 = await D(() => window.__deck25.plImportContent(JSON.stringify({ name: 'LifePackT', items: [{ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', label: 'Zoo' }] }), 't.deckpl'));
  check('Re-import adds no dupes', pl2 && pl2.n === 0, JSON.stringify(pl2));
  const plBad = await D(() => window.__deck25.plImportContent('not json', 't.deckpl'));
  check('Garbage returns null, no throw', plBad === null);

  // ——— Config + bridges ———
  check('Minimized live-pop defaults off, toggles', await D(() => window.__deck25.minPopCfg()) === false && (await D(() => window.__deck25.minPopCfg(true))) === true);
  await D(() => window.__deck25.minPopCfg(false));
  const br = await D(async () => ({ m: window.__deck25.netMetered(), np: window.__deck25.noPreload(), sw: await window.__deck25.showWindow(), rp: await window.__deck25.recPowerNow() }));
  check('Metered / noPreload / showWindow / recPower bridges', typeof br.m === 'boolean' && typeof br.np === 'boolean' && br.sw && br.sw.ok === true && br.rp && br.rp.ok === true, JSON.stringify({ m: br.m, np: br.np, sw: br.sw, held: br.rp && br.rp.held }));

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
