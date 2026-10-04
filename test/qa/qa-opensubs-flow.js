// OpenSubtitles in the subtitle dialog: without a key the dialog asks for it
// in place, saving it runs the search, results show right there, and "no
// results" / a rejected key are said plainly in the results box.
// OpenSubtitles is faked in the main process (no key or network needed).
// Usage: node test/qa/qa-opensubs-flow.js
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const cp = require('child_process');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-osflow'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const MEDIA = path.join(__dirname, '.tmp-osflow-files'); fs.rmSync(MEDIA, { recursive: true, force: true }); fs.mkdirSync(MEDIA, { recursive: true });
const FILE = path.join(MEDIA, 'Special.Ops.Lioness.S01E04.1080p.x265.mkv');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
(async () => {
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=10', '-f', 'lavfi', '-i', 'sine', '-t', '30', '-preset', 'ultrafast', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', FILE]);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const bin = process.env.DECK_EXE || path.join(PROJECT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const args = ['--user-data-dir=' + PROFILE].concat(process.platform === 'linux' ? ['--no-sandbox'] : []);
  const app = await electron.launch({ executablePath: bin, args: process.env.DECK_EXE ? args : args.concat(['.']), cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1400, height: 950 }); await page.waitForTimeout(2500);
  await app.evaluate(() => {
    const real = global.fetch;
    const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'Content-Type': 'application/json' } });
    global.__qaMode = 'ok';
    global.fetch = async (url, opts) => {
      const u = String(url);
      if (u.startsWith('https://api.opensubtitles.com/api/v1/subtitles')) {
        global.__qaSearch = u; global.__qaKey = opts && opts.headers && (opts.headers['Api-Key'] || opts.headers['api-key']);
        if (global.__qaMode === 'bad') return J({ message: 'Invalid API key' }, 401);
        if (global.__qaMode === 'none') return J({ data: [] });
        if (global.__qaMode === 'many') {
          // 15 results; the one matching the file's release (1080p x265) is 9th in OpenSubtitles' order.
          const rel = (k) => k === 8 ? 'Special.Ops.Lioness.S01E04.1080p.x265-ELiTE' : 'Special.Ops.Lioness.S01E04.720p.WEB.h264-GRP' + k;
          return J({ total_count: 15, total_pages: 1, data: Array.from({ length: 15 }, (_, k) => ({ id: String(k), attributes: { release: rel(k), language: 'en', download_count: 1000 - k, machine_translated: k === 0, files: [{ file_id: 100 + k, file_name: 'a.srt' }] } })) });
        }
        return J({ data: [{ id: '1', attributes: { release: 'Special.Ops.Lioness.S01E04.WEB', language: 'en', download_count: 1200, files: [{ file_id: 77, file_name: 'a.srt' }] } }] });
      }
      return real(url, opts);
    };
  });
  await page.evaluate((p) => __deck25.openLocalPaths([p], 0), FILE);
  await page.waitForTimeout(2500);
  await page.evaluate(() => __deck25.subOpen());
  await page.waitForSelector('#subModal'); await page.waitForTimeout(600);
  const s0 = await page.evaluate(() => ({ key: !document.getElementById('subKeyRow').hidden, idle: document.getElementById('subIdle').textContent }));
  check('No key: the dialog asks for it in place', s0.key && /API key above/.test(s0.idle), JSON.stringify(s0));
  await page.screenshot({ path: path.join(OUT, 'os-1-need-key.png') });
  await page.fill('#subKeyIn', 'qa-key-123');
  await page.click('#subKeySave');
  await page.waitForSelector('#subResults .sub-dl', { timeout: 10000 }).catch(() => {});
  const s1 = await page.evaluate(() => ({ key: !document.getElementById('subKeyRow').hidden, rows: document.querySelectorAll('#subResults .sub-row').length, cfg: __deck25.subCfg ? __deck25.subCfg().key : null }));
  const sent = await app.evaluate(() => ({ u: global.__qaSearch, k: global.__qaKey }));
  check('Saving the key searches straight away and lists results', !s1.key && s1.rows === 1 && sent.k === 'qa-key-123' && /query=special%20ops%20lioness/.test(sent.u) && /season_number=1&episode_number=4/.test(sent.u), JSON.stringify(s1) + ' ' + JSON.stringify(sent));
  await page.screenshot({ path: path.join(OUT, 'os-2-results.png') });
  const one = await page.evaluate(() => document.querySelector('#subResults .sub-count').textContent);
  check('One result says it is every match, not a limit', /OpenSubtitles has 1 English subtitle .*not a limit/.test(one), one);
  await app.evaluate(() => { global.__qaMode = 'many'; });
  await page.click('#subSearch');
  await page.waitForFunction(() => document.querySelectorAll('#subResults .sub-row').length > 1, null, { timeout: 10000 }).catch(() => {});
  const many = await page.evaluate(() => ({ n: document.querySelectorAll('#subResults .sub-row').length, head: document.querySelector('#subResults .sub-count').textContent, first: document.querySelector('#subResults .sub-row b').textContent, last: Array.from(document.querySelectorAll('#subResults .sub-row b')).pop().textContent }));
  check('Default shows 10, most relevant first (matching release on top, machine-translated last)', many.n === 10 && /Showing the 10 most relevant of 15/.test(many.head) && /1080p\.x265-ELiTE/.test(many.first) && !/GRP0$/.test(many.last), JSON.stringify(many));
  await page.screenshot({ path: path.join(OUT, 'os-4-many.png') });
  await page.click('#subClose');
  await page.click('#settingsBtn');
  await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
  await page.waitForTimeout(300);
  const lim0 = await page.evaluate(() => document.getElementById('setSubsLimit').value);
  await page.evaluate(() => { const l = document.getElementById('setSubsLimit'); l.scrollIntoView(); l.value = '3'; });
  await page.click('#settingsSave');
  await page.waitForTimeout(300);
  await page.evaluate(() => __deck25.subOpen());
  await page.waitForSelector('#subModal'); await page.waitForTimeout(400);
  await page.click('#subSearch');
  await page.waitForFunction(() => document.querySelectorAll('#subResults .sub-row').length > 0, null, { timeout: 10000 }).catch(() => {});
  const three = await page.evaluate(() => document.querySelectorAll('#subResults .sub-row').length);
  check('Settings ▸ Subtitles changes how many results show', lim0 === '10' && three === 3, lim0 + ' -> ' + three);
  await app.evaluate(() => { global.__qaMode = 'none'; });
  await page.click('#subSearch');
  await page.waitForFunction(() => /No English subtitles found/.test(document.getElementById('subResults').textContent), null, { timeout: 10000 }).catch(() => {});
  const s2 = await page.evaluate(() => document.getElementById('subResults').textContent);
  check('Nothing found is said plainly in the results', /No English subtitles found for "Special Ops Lioness" S1 E4/.test(s2), s2);
  await page.screenshot({ path: path.join(OUT, 'os-3-none.png') });
  await app.evaluate(() => { global.__qaMode = 'bad'; });
  await page.click('#subSearch');
  await page.waitForFunction(() => /rejected that API key/.test(document.getElementById('subResults').textContent), null, { timeout: 10000 }).catch(() => {});
  const s3 = await page.evaluate(() => ({ t: document.getElementById('subResults').textContent, key: !document.getElementById('subKeyRow').hidden }));
  check('A rejected key brings the key box back', /rejected that API key/.test(s3.t) && s3.key, JSON.stringify(s3));
  await app.close();
  fs.rmSync(MEDIA, { recursive: true, force: true });
  const pass = results.filter(Boolean).length;
  console.log('==== ' + pass + '/' + results.length + ' passed ====');
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
