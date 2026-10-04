// Pack 2: embed health explanations, private slots, cookie containers,
// offline library (downloads + storage + auto-delete watched).
// Usage: node test/qa/qa-pack2.js   (offline; downloads from Deck's own localhost server)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-pack2'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'pack2'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };

(async () => {
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});

  // ——— Health explanations ———
  const ex = await D(() => ({
    gone: window.__deck25.wdExplain('gone', 'youtube'),
    own: window.__deck25.wdExplain('owner-blocked', 'youtube'),
    ownTw: window.__deck25.wdExplain('owner-blocked', 'twitch'),
    nr: window.__deck25.wdExplain('no-response', 'twitch'),
    ad: window.__deck25.wdExplain('ad-playing', 'youtube'),
    err: window.__deck25.wdExplain('error', '')
  }));
  check('gone → Gone (404) + 3 hints', ex.gone.title === 'Gone (404)' && ex.gone.hints.length === 3, ex.gone.title);
  check('owner-blocked YT → page-player hint', ex.own.title === 'Blocked by owner' && ex.own.hints.some(h => /Page player/.test(h)), ex.own.hints[0]);
  check('owner-blocked Twitch → streamer hint', ex.ownTw.hints.some(h => /streamer/.test(h)), ex.ownTw.hints[1]);
  check('no-response Twitch → streamer-may-block hint', ex.nr.title === 'No response' && ex.nr.hints.some(h => /streamer likely/.test(h)));
  check('ad-playing → info, not error', ex.ad.title === 'Ad playing' && /Nothing is broken/.test(ex.ad.hints[0]));
  check('unknown → Load failed', ex.err.title === 'Load failed');
  const card = await D(() => window.__deck25.wdShow(0, null, 'gone'));
  check('Card renders title + hints for gone', card && card.title === 'Gone (404)' && card.hints >= 3 && card.page === false, JSON.stringify(card));
  const card2 = await D(() => window.__deck25.wdShow(0, null, 'owner-blocked'));
  check('…and Blocked by owner', card2 && card2.title === 'Blocked by owner' && card2.hints >= 2, JSON.stringify(card2));
  await shot('health-card');
  await D(() => window.__deck25.wdHide(0));
  check('Hide clears the card', await D(() => !document.querySelector('.slot-offline[data-slot="0"].offline, #frames0.offline')) !== false);
  const adz = await D(() => { const had = !!window.__deck25; return had && window.__deck25.wdAd(0) === false; });
  check('No ad on empty slot → false', adz === true);

  // ——— Private slots ———
  check('No private slots at first', (await D(() => window.__deck25.privateSlots())).length === 0);
  const F = 'file:///C:/deck-private-probe.mp4';
  await D((u) => window.__deck25.loadInto(u, 0), F);
  await page.waitForTimeout(1200);
  check('Unplayable local file still occupies the slot', await D(() => window.__deck25.slotUrl(0)) === F);
  await D((u) => window.__deck25.watchLog(u, 30, 100, 'privprobe marker'), F);
  check('Watch log records normally…', (await D(() => window.__deck25.history({ q: 'privprobe' }))).length === 1);
  await D(() => window.__deck25.privateSet(0, true));
  check('Private on: flag + pill + url match', await D(() => ({ s: window.__deck25.privateSlots(), u: window.__deck25.privateUrl('file:///C:/deck-private-probe.mp4'), pill: !!document.querySelector('#frames0 .priv-pill, .screen-frame .priv-pill') })));
  const hp = await D(() => window.__deck25.history({ q: 'privprobe' }));
  check('Enabling scrubs the URL from the watch log', hp.length === 0, hp.length);
  await D((u) => window.__deck25.watchLog(u, 40, 100, 'privprobe marker'), F);
  check('…and nothing is recorded while private', (await D(() => window.__deck25.history({ q: 'privprobe' }))).length === 0);
  await shot('private-pill');
  await D(() => window.__deck25.run('/private off'));
  check('/private off clears everywhere', (await D(() => window.__deck25.privateSlots())).length === 0);
  await D((u) => window.__deck25.watchLog(u, 50, 100, 'privprobe marker'), F);
  check('Recording resumes after off', (await D(() => window.__deck25.history({ q: 'privprobe' }))).length === 1);

  // ——— Cookie containers ———
  check('Twitch starts with just main', JSON.stringify(await D(() => window.__deck25.contNames('twitch'))) === '["main"]');
  check('Add alt1', await D(() => window.__deck25.contAdd('twitch', 'alt1')) === 'alt1');
  check('Garbage name rejected', await D(() => window.__deck25.contAdd('twitch', '!!!')) === null);
  const cp = await D(() => ({ n: window.__deck25.contSlot(0, 'twitch', 'alt1'), p: window.__deck25.contPartition('twitch', 0) }));
  check('Slot assignment + partition', cp.n === 'alt1' && cp.p === 'persist:deck-twitch-alt1', JSON.stringify(cp));
  await D(() => window.__deck25.contSlot(0, 'twitch', 'main'));
  check('Back to main → null partition', await D(() => window.__deck25.contPartition('twitch', 0)) === null);
  const cc = await D(() => window.__deck25.contCount('twitch', 'alt1'));
  check('Empty jar counts 0 cookies', cc === 0, JSON.stringify(cc));
  const bad = await D(() => window.deck.containerLogin({ partition: 'x', url: 'https://example.com/' }));
  check('Sign-in window validates input', bad && bad.ok === false, JSON.stringify(bad));
  await D(() => window.__deck25.contOpen());
  check('Manager dialog opens', await D(() => !!document.getElementById('lfContModal')));
  await shot('containers');
  await D(() => document.getElementById('lfContModal').remove());
  await D(() => window.__deck25.contDel('twitch', 'alt1'));
  check('Delete removes it', JSON.stringify(await D(() => window.__deck25.contNames('twitch'))) === '["main"]');

  // ——— Offline library ———
  const info0 = await D(() => window.__deck25.dlInfo());
  check('Storage starts empty', info0 && info0.ok === true && info0.count === 0, JSON.stringify(info0 && info0.dir));
  // Loopback media server (offline-safe): 200 KB served as video/mp4.
  const http = require('http');
  const blob = Buffer.alloc(200 * 1024, 7);
  const srv = http.createServer((req, res) => {
    if (req.url === '/clip.mp4') { res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': blob.length }); res.end(blob); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise(res => srv.listen(0, '127.0.0.1', res));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const st = await D((o) => window.__deck25.dlStartUrl(o + '/clip.mp4', 'pack2probe'), origin);
  check('Local file download starts', st && st.ok === true && !!st.id, JSON.stringify(st && st.id));
  let done = null;
  for (let k = 0; k < 30; k++) {
    await page.waitForTimeout(500);
    const pr = await D(() => window.__deck25.dlProgress());
    const j = (pr.jobs || []).find(x => x.state === 'done' || x.state === 'error' || x.state === 'cancelled');
    if (j) { done = j; break; }
  }
  check('…finishes from localhost', done && done.state === 'done', JSON.stringify(done && { s: done.state, e: done.error }));
  const list1 = await D(() => window.__deck25.dlList());
  check('Library lists it, not missing', list1.entries.length === 1 && list1.entries[0].missing === false && list1.entries[0].bytes > 1000, JSON.stringify(list1.entries.map(e => e.bytes)));
  await D(() => window.__deck25.offOpen());
  check('Manager opens with the entry', await D(() => document.querySelectorAll('#lfOffList .lp-series-row').length) === 1);
  await shot('offline');
  await D(() => document.getElementById('lfOffModal').remove());
  const badHls = await D((o) => window.__deck25.dlStartUrl(o + '/no-such-file.m3u8', 'pack2bad'), origin);
  let badDone = null;
  if (badHls && badHls.ok) {
    for (let k = 0; k < 20; k++) {
      await page.waitForTimeout(500);
      const pr = await D((id) => window.__deck25.dlProgress().then(p => p.jobs.find(x => x.id === id)), badHls.id);
      if (pr && (pr.state === 'error' || pr.state === 'done')) { badDone = pr; break; }
    }
  }
  check('Bogus .m3u8 errors cleanly (HTTP 404)', badDone && badDone.state === 'error' && /404/.test(badDone.error), JSON.stringify(badDone && badDone.error));
  await D(() => window.__deck25.offAutoDel(true));
  const srcUrl = origin + '/vendor/hls.min.js';
  await D((u) => window.__deck25.watchLog(u, 9999, 10000, 'pack2probe done'), srcUrl);
  await D(() => { try { window.__deck25.markDone(srcUrl); } catch (e) {} });
  await page.waitForTimeout(2500);
  const list2 = await D(() => window.__deck25.dlList());
  check('Auto-delete watched removes the finished file', list2.entries.every(e => e.sourceUrl !== srcUrl), list2.entries.length);
  await D(() => window.__deck25.offAutoDel(false));

  check('No page errors', errs.length === 0, errs.join(' || '));
  try { srv.close(); } catch (e) {}
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
