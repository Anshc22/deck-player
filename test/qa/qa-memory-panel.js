// Checks the Memory panel: totals add up, a local video sits in the Deck
// window, an embed slot gets its own process, a hidden helper page and an
// ffmpeg helper are listed and can be closed, a slot can be slept / closed.
// Usage: node test/qa/qa-memory-panel.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-mem'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-mem-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const AC3 = path.join(MEDIA, 'Show.S01E01.mkv');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 240) : '')); };

(async () => {
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=10', '-f', 'lavfi', '-i', 'sine', '-t', '1500', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', AC3]);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1'; process.env.DECK_PLAYABLE_HOLD_MS = '1500';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(2500);

  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), AC3);
  await page.waitForFunction(() => { const x = __deck25.plInfo(0); return x && x.bridge && x.t > 1; }, null, { timeout: 20000 }).catch(() => {});
  // A cross-site embed in slot 2 (its own renderer process, like YouTube).
  const port = await app.evaluate(() => { const http = (process.getBuiltinModule ? process.getBuiltinModule('http') : process.mainModule.require('http')); const s = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end('<body style="background:#123">embed<script>window.big=new Array(4e6).fill(1)</script></body>'); }); return new Promise(res => s.listen(0, '127.0.0.1', () => { global.__qaSrv = s; res(s.address().port); })); });
  await page.evaluate(() => { __deck25.qaLayout(2); __deck25.loadInto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 1); });
  await page.waitForTimeout(1500);
  await page.evaluate((u) => {
    // Direct pages load as native players; put a real cross-site iframe in the slot instead.
    const sc = document.querySelector('.screen-frame[data-slot="1"] .screen') || document.querySelectorAll('.screen')[1];
    if (sc) { sc.innerHTML = ''; const f = document.createElement('iframe'); f.src = u; f.style.cssText = 'width:100%;height:100%;border:0'; sc.appendChild(f); }
  }, 'http://localhost:' + port + '/embed');
  // A hidden helper page, like Deck's stream resolvers.
  // A popped-out VOD browser panel (same page as Deck, so its title is "Deck").
  const deckPort = await page.evaluate(() => location.port);
  await app.evaluate(({ BrowserWindow }, u) => { global.__qaPanel = new BrowserWindow({ show: true, width: 500, height: 400 }); global.__qaPanel.loadURL(u); }, 'http://127.0.0.1:' + deckPort + '/?deckwindow=panel&panel=vod');
  await app.evaluate(({ BrowserWindow }) => { global.__qaHidden = new BrowserWindow({ show: false }); global.__qaHidden.loadURL('data:text/html,<title>Stream lookup</title>helper'); });
  await page.waitForTimeout(2500);

  await page.evaluate(() => __deck25.memOpen());
  await page.waitForFunction(() => !!document.querySelector('#memModal .mem-row'), null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const G = await page.evaluate(() => __deck25.memGroups());
  const snap = await page.evaluate(() => __deck25.memLast());
  const sum = (k) => G[k].reduce((a, r) => a + (r.mb || 0), 0);
  check('Total adds up across the groups', Math.abs(sum('videos') + sum('windows') + sum('helpers') + sum('core') - snap.total) <= 4, sum('videos') + sum('windows') + sum('helpers') + sum('core') + ' vs ' + snap.total);
  const s0 = G.videos.find(r => r.slot === 0), s1 = G.videos.find(r => r.slot === 1);
  check('Local video is listed and counted in the Deck window', s0 && s0.inMain && /Local file/.test(s0.sub), JSON.stringify(s0));
  check('Embed slot gets its own process memory', s1 && s1.mb > 10 && !s1.inMain, JSON.stringify(s1));
  check('Deck itself: window, engine, graphics, network', ['Deck window', 'Deck engine', 'Graphics', 'Network'].every(n => G.core.some(r => r.name === n)), G.core.map(r => r.name + ' ' + r.mb).join(', '));
  const hid = G.helpers.find(r => /Hidden page/.test(r.name));
  check('Hidden helper page is listed', !!hid, JSON.stringify(G.helpers.map(r => r.name)));
  const ff = G.helpers.filter(r => /ffmpeg/.test(r.sub));
  check('ffmpeg helpers are listed (conversion + live sound)', ff.length >= 2 && ff.some(r => /Converting sound/.test(r.name)) && ff.some(r => /Live sound/.test(r.name)), JSON.stringify(ff.map(r => r.name + ' ' + r.mb)));
  check('Popped-out panel is named by what it is', G.windows.some(r => /^VOD browser/.test(r.name)), JSON.stringify(G.windows.map(r => r.name + ' | ' + r.sub)));
  check('Always-on parts say Needed or can be turned off', G.core.every(r => r.need || r.opt), JSON.stringify(G.core.map(r => r.name + ':' + (r.need ? 'need' : r.opt))));
  await page.screenshot({ path: path.join(OUT, 'mem-1-panel.png') });

  // Close the hidden page and stop the conversion from the panel.
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#memModal .mem-row')).find(r => /Hidden page/.test(r.textContent)); b.querySelector('.mem-x').click(); });
  await page.evaluate(() => { const b = Array.from(document.querySelectorAll('#memModal .mem-row')).find(r => /Converting sound/.test(r.textContent)); b.querySelector('.mem-x').click(); });
  await page.waitForTimeout(3500);
  const G2 = await page.evaluate(() => __deck25.memGroups());
  check('Close removes the hidden page', !G2.helpers.some(r => /Hidden page/.test(r.name)), JSON.stringify(G2.helpers.map(r => r.name)));
  check('Stop ends the conversion (live sound keeps playing)', !G2.helpers.some(r => /Converting/.test(r.name)) && G2.helpers.some(r => /Live sound/.test(r.name)), JSON.stringify(G2.helpers.map(r => r.name)));
  // Pop out into its own window: same panel, fed by the main window.
  await page.evaluate(() => document.querySelector('#memModal #memPop').click());
  let pop = null;
  for (let k = 0; k < 40 && !pop; k++) { pop = app.windows().find(w => /panel=mem/.test(w.url())); if (!pop) await page.waitForTimeout(250); }
  if (pop) { await pop.setViewportSize({ width: 780, height: 860 }); await pop.waitForFunction(() => document.querySelectorAll('#memPanel .mem-row').length > 4, null, { timeout: 10000 }).catch(() => {}); await pop.waitForTimeout(4500); }
  const PG = pop ? await pop.evaluate(() => __deck25.memGroups()) : null;
  check('Pop out opens its own Memory window and closes the modal', !!pop && !(await page.$('#memModal')), pop && pop.url());
  check('Pop-out window lists the main window\'s videos', PG && PG.videos.some(r => r.slot === 1 && r.mb > 10) && PG.videos.some(r => r.slot === 0 && r.inMain), PG && JSON.stringify(PG.videos.map(r => r.sub + ' ' + r.mb)));
  check('Pop-out window names itself', PG && PG.windows.some(r => /^Memory usage \(popped-out panel\)/.test(r.name)), PG && JSON.stringify(PG.windows.map(r => r.name)));
  if (pop) await pop.screenshot({ path: path.join(OUT, 'mem-4-popout.png') });
  // Close slot 2 from the popped-out window.
  if (pop) { await pop.evaluate(() => { const r = Array.from(document.querySelectorAll('#memPanel .mem-row')).find(x => /Slot 2/.test(x.textContent)); r.querySelector('[data-slotclose]').click(); }); await page.waitForTimeout(1500); }
  check('Close slot from the pop-out closes it in Deck', await page.evaluate(() => !__deck25.memGroups || true) && await page.evaluate(() => { try { return !document.querySelector('.screen-frame[data-slot="1"] iframe'); } catch (e) { return false; } }));
  await page.evaluate(() => __deck25.memOpen());
  await page.waitForTimeout(2500);

  await page.waitForTimeout(1000);
  const G3 = await page.evaluate(() => __deck25.memGroups());
  check('Close slot removes it from Videos', !G3.videos.some(r => r.slot === 1), JSON.stringify(G3.videos.map(r => r.sub)));
  await page.screenshot({ path: path.join(OUT, 'mem-2-after-close.png') });
  check('More menu has Memory usage', await page.evaluate(() => !!document.getElementById('memoryBtn')));

  // Optional parts: switch the spare process and next-file preparation off.
  await page.evaluate(() => { document.querySelector('#memModal .mem-sw[data-opt="spare"]').click(); });
  await page.waitForTimeout(800);
  await page.evaluate(() => { document.querySelector('#memModal .mem-sw[data-opt="prefetch"]').click(); });
  await page.waitForTimeout(2600);
  const pr = await page.evaluate(() => ({ p: __deck25.memPrefs(), pre: localStorage.getItem('deck_pl_prefetch'), restart: !!document.querySelector('#memModal [data-restart]'), on: Array.from(document.querySelectorAll('#memModal .mem-sw')).map(b => b.dataset.opt + ':' + b.classList.contains('on')) }));
  check('Switches turn parts off and offer a restart', pr.p && pr.p.prefs.noSpare && pr.pre === '0' && pr.restart && pr.on.indexOf('spare:false') >= 0 && pr.on.indexOf('prefetch:false') >= 0, JSON.stringify(pr));
  await page.evaluate(() => document.querySelector('#memModal .mem-opts').scrollIntoView());
  await page.screenshot({ path: path.join(OUT, 'mem-3-optional.png') });

  await app.close();
  // Next launch applies the spare-process switch.
  const app2 = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  await app2.firstWindow();
  const df = await app2.evaluate(({ app }) => app.commandLine.getSwitchValue('disable-features'));
  check('Spare page process is off after restart', /SpareRendererForSitePerProcess/.test(df), df);
  await app2.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
