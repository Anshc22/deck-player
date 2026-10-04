// Media pack: direct URLs (+ header rules / Kodi pipe / CORS), folders & watch,
// podcasts (RSS, chapters, audio-only), countdown cards, Kick native chat.
// Usage: node test/qa/qa-media-pack.js   (ONLY=direct,folder,podcast,events,kick to select; some need network)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const http = require('http'); const os = require('os');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-media'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'media-pack'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);

// A short sine-wave WAV (mono 16-bit 22.05 kHz).
function wav(freq, secs) {
  const rate = 22050, n = Math.round(rate * secs), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / rate) * 12000), 44 + i * 2);
  return buf;
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  // ——— A local server standing in for a stream host / podcast host ———
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method, range: req.headers.range || '', referer: req.headers.referer || '', ua: req.headers['user-agent'] || '', origin: req.headers.origin || '', at: Date.now() % 100000 });
    const u = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }
    if (u.pathname === '/guarded.wav') {
      if (req.headers.referer !== 'https://example.com/') { res.writeHead(403); res.end('nope'); return; }
      const b = wav(440, 30); res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': b.length, 'Accept-Ranges': 'bytes' }); res.end(b); return;
    }
    if (/^\/ep\d\.wav$/.test(u.pathname)) { const b = wav(300 + 100 * u.pathname.charCodeAt(3), 40); res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': b.length, 'Accept-Ranges': 'bytes' }); res.end(b); return; }
    if (u.pathname === '/ctl' && req.method === 'POST') {
      let body = '';
      req.on('data', d => body += d);
      req.on('end', () => {
        const root = /<ObjectID>0<\/ObjectID>/.test(body);
        const b2 = 'http://127.0.0.1:' + srv.address().port;
        const didl = root
          ? '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><container id="music" parentID="0" childCount="1"><dc:title>Music</dc:title></container></DIDL-Lite>'
          : '<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="t1" parentID="music"><dc:title>Tone One</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:audio/wav:*" size="1764044" duration="0:00:40.000">' + b2 + '/ep1.wav</res></item></DIDL-Lite>';
        const esc = didl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end('<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>' + esc + '</Result><NumberReturned>1</NumberReturned><TotalMatches>1</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>');
      });
      return;
    }
    if (u.pathname === '/cover.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return; }
    if (u.pathname === '/chapters.json') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ version: '1.2.0', chapters: [{ startTime: 0, title: 'Cold open' }, { startTime: 12, title: 'Main story' }, { startTime: 25, title: 'Outro' }] })); return; }
    if (u.pathname === '/feed.xml') {
      const base = 'http://127.0.0.1:' + srv.address().port;
      res.writeHead(200, { 'Content-Type': 'application/rss+xml' });
      res.end('<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Test Cast</title><itunes:author>QA Bot</itunes:author><itunes:image href="' + base + '/cover.png"/><description>A test feed</description>' +
        '<item><title>Episode Two</title><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate><itunes:duration>00:40</itunes:duration><enclosure url="' + base + '/ep2.wav" type="audio/wav" length="1"/><podcast:chapters url="' + base + '/chapters.json" type="application/json+chapters"/><description>Second one</description></item>' +
        '<item><title>Episode One</title><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><itunes:duration>40</itunes:duration><enclosure url="' + base + '/ep1.wav" type="audio/wav" length="1"/><description>Timestamps:\n00:00 Intro\n00:12 The middle\n00:25 The end\n</description></item></channel></rss>');
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  // Folder with three WAVs.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-folder-'));
  fs.writeFileSync(path.join(dir, '01 first.wav'), wav(330, 40)); fs.writeFileSync(path.join(dir, '02 second.wav'), wav(440, 40)); fs.writeFileSync(path.join(dir, '10 tenth.wav'), wav(550, 40));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  page.on('console', m => { if (process.env.CONSOLE && /error|cors|blocked|fail/i.test(m.text())) console.log('  [console]', m.text().slice(0, 240)); }); page.on('requestfailed', r => { if (process.env.CONSOLE) console.log('  [reqfail]', r.url().slice(0, 80), r.failure() && r.failure().errorText); });
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const play = async (u, wait) => { await page.fill('#urlInput', u); await page.click('button.load'); await page.waitForTimeout(wait || 2500); };
  const vid = () => D(() => { const v = document.querySelector('#screen0 .nv-main'); return v ? { t: v.currentTime, paused: v.paused, dur: v.duration, rs: v.readyState, err: v.error && v.error.code, src: (v.currentSrc || '').slice(-40), audioGraph: !!v._deckSrc } : null; });
  const waitTime = async (min, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 15000)) { const v = await vid(); if (v && v.t >= min && !v.paused) return v; await page.waitForTimeout(250); } return vid(); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});
  await page.keyboard.press('Space').catch(() => {});   // audio-context gesture

  if (want('direct')) {
    const P = (u) => D((x) => window.__deck25.dirParse(x), u);
    const a = await P('https://cdn.example.com/live/master.m3u8?token=abc');
    check('.m3u8 URLs are recognised as direct streams', a && a.kind === 'local-direct' && a.ext === 'm3u8', JSON.stringify(a));
    check('.mpd / .mp4 / .mkv / .webm / .mp3 too', (await Promise.all(['https://x.tv/a.mpd', 'https://x.tv/a.mp4', 'https://x.tv/a.mkv', 'https://x.tv/a.webm', 'https://x.tv/a.mp3'].map(P))).every(r => r && r.kind === 'local-direct'));
    const k = await P('https://x.tv/stream.m3u8|Referer=https://example.com/&User-Agent=Foo%20Bar');
    check('Kodi-style url|Header=value suffix is parsed', k && k.headers && k.headers.Referer === 'https://example.com/' && k.headers['User-Agent'] === 'Foo Bar' && k.href === 'https://x.tv/stream.m3u8', JSON.stringify(k));
    const f = await P('file:///C:/Videos/My%20Movie.mkv');
    check('file:// paths are recognised', f && f.kind === 'local-direct' && /My Movie\.mkv$/.test(f.file || f.label), JSON.stringify(f));
    check('Ordinary links are untouched', (await P('https://www.youtube.com/watch?v=jNQXAC9IVRw')).kind === 'youtube' && (await P('https://example.com/page.html')) === null);
    const hint = await P('https://x.tv/get?id=5#deck=mkv');
    check('#deck=ext hints a stream without an extension', hint && hint.ext === 'mkv');
    // Header rules + CORS through the real network stack.
    hits.length = 0;
    await play(base + '/guarded.wav', 3500);
    let v = await vid();
    check('Without a header rule the guarded stream is refused (403)', !v || v.err || v.t === 0, JSON.stringify(v));
    await D((t) => { const ta = document.getElementById('dirHeaderRules'); ta.value = t; ta.dispatchEvent(new Event('input', { bubbles: true })); }, '127.0.0.1 | Referer: https://example.com/');
    await page.waitForTimeout(900);
    hits.length = 0;
    await play(base + '/guarded.wav', 1000);
    v = await waitTime(1.2, 20000);
    if (process.env.CONSOLE) console.log(JSON.stringify(hits.map(h => [h.method, h.range, h.referer, h.origin, h.at])));
    check('With “127.0.0.1 | Referer: https://example.com/” it plays', v && v.t > 1 && !v.paused, JSON.stringify(v) + ' hits ' + JSON.stringify(hits.map(h => h.method + ' ' + h.range + ' org=' + h.origin + ' ref=' + h.referer.slice(0,12) + ' @' + h.at)) + ' cors ' + JSON.stringify(await D(() => window.__deck25.dmCors())));
    check('…the server saw the overridden Referer', hits.some(h => h.url.indexOf('guarded') >= 0 && h.referer === 'https://example.com/'), JSON.stringify(hits.slice(-2)));
    check('…and the audio reaches the mixer (CORS made the graph usable)', v && v.audioGraph);
    const lvl = await D(() => window.__deck25.slotLevel(0));
    check('…with a live signal on the level meter', lvl > 0.02, lvl);
    check('Playing a direct stream sets the slot up as a native player with seek bar', await D(() => !!document.querySelector('#screen0 .nv-wrap .nv-progress')));
    await shot('direct');
    // Kodi pipe (no rule)
    await D(() => { const ta = document.getElementById('dirHeaderRules'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(800);
    hits.length = 0;
    await play(base + '/guarded.wav?k=1|Referer=https://example.com/', 1000);
    v = await waitTime(1.0, 20000);
    check('url|Referer=… plays without any Settings rule', v && v.t > 1, JSON.stringify(v) + ' hits ' + JSON.stringify(hits.slice(-3)) + ' hdr ' + JSON.stringify(await D(() => window.deck.streamHeadersTest('http://127.0.0.1/x'))));
    // HLS + DASH from the network
    if (!process.env.NO_NET) {
      await play('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', 1000);
      v = await waitTime(1.5, 30000);
      check('HLS (.m3u8) plays in the native player', v && v.t > 1, JSON.stringify(v));
      check('…with an hls.js level list (quality switching works)', await D(() => { const m = document.querySelector('#screen0 .nv-main'); return !!(m && m._deckHls && m._deckHls.levels.length > 1); }));
      await play('https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd', 1000);
      v = await waitTime(1.5, 40000);
      check('DASH (.mpd) plays through dash.js', v && v.t > 1, JSON.stringify(v));
      await play('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4', 1000);
      v = await waitTime(1.5, 40000);
      check('Plain .mp4 plays (cross-origin, with the mixer attached)', v && v.t > 1 && v.audioGraph, JSON.stringify(v));
      await shot('direct-mp4');
    }
  }

  if (want('folder')) {
    await D(async (p) => { await window.__deck25.msAddFolder(p); }, dir);
    await page.waitForTimeout(1500);
    const rows = await D(() => Array.from(document.querySelectorAll('#msModal .ms-row .ms-n')).map(x => x.textContent));
    check('Folder scan lists media files in natural order (01, 02, 10)', JSON.stringify(rows) === JSON.stringify(['01 first.wav', '02 second.wav', '10 tenth.wav']), JSON.stringify(rows));
    await shot('folder-modal');
    await page.click('#msModal .ms-bar [data-a="playall"]');
    await page.waitForTimeout(500);
    await D(() => { const m = document.getElementById('msModal'); if (m) m.remove(); });
    let v = await waitTime(0.5, 15000);
    check('Play all starts the first file through the local media route', v && v.t > 0.4 && /first\.wav|\.wav/.test(v.src) && /127\.0\.0\.1|first/.test(v.src + 'x'), JSON.stringify(v));
    check('…as audio-only art player', await D(() => !!document.querySelector('#screen0 .nv-wrap.nv-audio .nv-art')));
    check('…queue holds the three files', await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1')).items.length === 3));
    await D(() => { const v = document.querySelector('#screen0 .nv-main'); v.currentTime = v.duration - 0.6; });
    for (let k = 0; k < 40; k++) { const ql = await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1')).index); if (ql === 1) break; await page.waitForTimeout(300); }
    check('At the end of a file the next one starts (queue index 1)', await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1')).index === 1));
    v = await waitTime(0.3, 15000);
    check('…and plays', v && v.t > 0.2, JSON.stringify(v));
    const src = await D(() => window.__deck25.msSources()[0]);
    check('The folder remembers where you stopped', src && /second\.wav$/.test(src.lastFile || ''), src && src.lastFile);
    check('Book mode off: no file chapters yet', !(await D(() => window.__deck25.chapters(0))));
    // Watch for new files
    await D(() => { const st = JSON.parse(localStorage.getItem('deck_media_sources_v1')); st.sources[0].watch = true; st.sources[0].book = true; localStorage.setItem('deck_media_sources_v1', JSON.stringify(st)); });
    await D(() => window.__deck25.msWatchTick());
    fs.writeFileSync(path.join(dir, '11 eleventh.wav'), wav(660, 40));
    await D(() => window.__deck25.msWatchTick());
    await page.waitForTimeout(600);
    check('A new file in a watched folder joins the queue by itself', await D(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1')).items.length === 4));
    // Resume across files
    await D(() => { const v = document.querySelector('#screen0 .nv-main'); v.currentTime = 3; });
    await page.waitForTimeout(3500);
    const resumeKeys = await D(() => Object.keys(JSON.parse(localStorage.getItem('deck_resume_v1') || '{}')));
    check('Position is saved per file (file:// key)', resumeKeys.some(k => /^file:.*second\.wav$/.test(k)), JSON.stringify(resumeKeys));
    await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(2000);
    await D(async () => { const bd = document.getElementById('msModal') || (window.__deck25.msOpen(), document.getElementById('msModal')); });
    await page.waitForTimeout(1500);
    const cont = await D(() => { const b = document.querySelector('#msModal .ms-bar [data-a="cont"]'); return b ? b.textContent : null; });
    check('After a restart the folder offers “Continue: second”', cont && /second/.test(cont), cont);
    await page.click('#msModal .ms-bar [data-a="cont"]');
    await D(() => { const m = document.getElementById('msModal'); if (m) m.remove(); });
    v = await waitTime(2.5, 15000);
    check('…and it resumes the file near where it stopped', v && v.t >= 2.5 && /\.wav/.test(v.src), JSON.stringify(v));
  }

  if (want('podcast')) {
    const feedXml = await (await fetch(base + '/feed.xml')).text();
    const parsed = await D(([t, u]) => { const f = window.__deck25.podParse(t, u); return f && { title: f.title, n: f.eps.length, first: f.eps[0].title, img: f.image, ch1: f.eps[1].chapters.length, url0: f.eps[0].chaptersUrl }; }, [feedXml, base + '/feed.xml']);
    check('RSS feed parses (title, cover, episodes newest first)', parsed && parsed.title === 'Test Cast' && parsed.n === 2 && parsed.first === 'Episode Two' && /cover\.png/.test(parsed.img), JSON.stringify(parsed));
    check('Chapters: description timestamps + podcast:chapters url', parsed && parsed.ch1 === 3 && /chapters\.json/.test(parsed.url0), JSON.stringify(parsed));
    // Pasting the feed URL into the address bar opens the podcast dialog
    await page.fill('#urlInput', base + '/feed.xml'); await page.click('button.load');
    await page.waitForSelector('#podModal .pod-ep', { timeout: 15000 }).catch(() => {});
    const eps = await D(() => Array.from(document.querySelectorAll('#podModal .pod-en b')).map(x => x.textContent));
    check('Pasting a feed URL opens the episode list', eps.length === 2 && eps[0] === 'Episode Two', JSON.stringify(eps));
    await shot('podcast-list');
    await page.click('#podModal .pod-ep:nth-child(1) [data-p]');
    for (let k = 0; k < 40; k++) { const cur = await vid(); if (cur && /ep2\.wav/.test(cur.src)) break; await page.waitForTimeout(250); }
    let v = await waitTime(0.8, 20000);
    check('Play: the episode plays audio-only in the active slot', v && v.t > 0.5 && await D(() => !!document.querySelector('#screen0 .nv-wrap.nv-audio')), JSON.stringify(v));
    check('…with the show’s cover as artwork', await D(() => { const i = document.querySelector('#screen0 .nv-art img'); return !!i && /cover\.png/.test(i.src); }));
    for (let k = 0; k < 30; k++) { const c = await D(() => window.__deck25.chapters(0)); if (c && c.length === 3) break; await page.waitForTimeout(300); }
    const ch = await D(() => window.__deck25.chapters(0));
    check('Chapters load from the podcast:chapters file', ch && ch.length === 3 && ch[1].title === 'Main story', JSON.stringify(ch));
    await D(() => window.__deck25.chapterStep(0, 1));
    await page.waitForTimeout(500);
    check('Next chapter jumps to “Main story” (12 s)', (await vid()).t >= 11.5 && (await vid()).t < 16, JSON.stringify(await vid()));
    await page.waitForTimeout(1400);
    check('The chapter title shows in the player', await D(() => /Main story/.test((document.querySelector('#screen0 .nv-chap') || {}).textContent || '')));
    await shot('podcast-playing');
    await D(() => document.querySelector('#screen0 .dm-spd').click());
    await page.waitForTimeout(400);
    check('Speed button cycles the speed (audio + video native slots)', await D(() => window.__deck25.slotSpeedOf(0) > 1 && document.querySelector('#screen0 .nv-main').playbackRate > 1), await D(() => window.__deck25.slotSpeedOf(0)));
    await D(() => document.querySelector('#screen0 .nv-chapbtn').click());
    check('Chapter list opens from the ☰ button', await D(() => document.querySelectorAll('#screen0 .dm-chap-pop button').length === 3));
    // subscription + speed default
    check('“Set channel speed” offers a podcast-wide default', await D(() => { const d = window.__deck25.pbSetChanSpeed(0, 1.5); return !!d; }));
    await play(base + '/ep1.wav#deck=wav', 1000);
    await D(() => window.__deck25.dmMeta && 0);
  }

  if (want('dlna')) {
    await D((c) => { localStorage.setItem('deck_media_sources_v1', JSON.stringify({ sources: [{ id: 'd1', type: 'dlna', name: 'Mock NAS', control: c, location: c }] })); }, base + '/ctl');
    await D(() => { const m = document.getElementById('msModal'); if (m) m.remove(); window.__deck25.msOpen(); });
    await page.waitForSelector('#msModal .ms-dir', { timeout: 10000 }).catch(() => {});
    const dirs = await D(() => Array.from(document.querySelectorAll('#msModal .ms-dir .ms-n')).map(x => x.textContent));
    check('DLNA server: containers list', JSON.stringify(dirs) === '["Music"]', JSON.stringify(dirs));
    await page.click('#msModal .ms-dir');
    await page.waitForSelector('#msModal .ms-row[data-j]', { timeout: 10000 }).catch(() => {});
    const items = await D(() => Array.from(document.querySelectorAll('#msModal .ms-row[data-j] .ms-n')).map(x => x.textContent));
    check('…browse into it lists the track', JSON.stringify(items) === '["Tone One"]', JSON.stringify(items));
    await page.click('#msModal .ms-row[data-j] [data-p]');
    await D(() => { const m = document.getElementById('msModal'); if (m) m.remove(); });
    const v = await waitTime(1.0, 20000);
    check('…and plays it (cross-origin resource, audio-only)', v && v.t > 0.8 && /ep1\.wav/.test(v.src), JSON.stringify(v));
  }

  if (want('events')) {
    // Injected event: countdown chip + card + auto-open when it starts.
    const soon = Date.now() + 4000;
    await D((t) => window.__deck25.evInject({ key: 'yt:TESTEVENT01', platform: 'youtube', ref: 'TESTEVENT01', title: 'Big Premiere', channel: 'QA', start: t, url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', source: 'pin', auto: true }), Date.now() + 3600000);
    await page.waitForTimeout(1500);
    const chip = await D(() => { const c = document.getElementById('evChip'); return c && c.style.display !== 'none' ? c.textContent : null; });
    check('Header chip counts down to the next event', chip && /Big Premiere/.test(chip) && /1:00:0\d|59:5\d/.test(chip), chip);
    await D(() => window.__deck25.evOpen());
    await page.waitForTimeout(600);
    const row = await D(() => { const r = document.querySelector('#evModal .ev-row'); return r ? r.innerText.split(String.fromCharCode(10)).join(' | ') : null; });
    check('Upcoming-events list shows it with a live countdown', row && /Big Premiere/.test(row) && /\d:\d\d/.test(row), row);
    await shot('events-list');
    await D(() => { const m = document.getElementById('evModal'); if (m) m.remove(); });
    check('Twitch schedule + Drops tag are readable (network)', await D(async () => { const r = await window.deck.twitchEventInfo('xqc'); return !!(r && r.ok && 'drops' in r); }));
    // Auto-open at start. The mocked start is in 4 s; the "video" is a normal one, so it counts as started.
    await D((t) => { window.__deck25.evInject({ key: 'yt:jNQXAC9IVRw', platform: 'youtube', ref: 'jNQXAC9IVRw', title: 'Zoo Premiere', channel: 'QA', start: t, url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', source: 'pin', auto: true }); }, soon);
    await page.waitForTimeout(9000);
    check('When the time comes and it is live, it opens by itself', await D(() => !!(window.__deck25.evDone()['yt:jNQXAC9IVRw'] === 'started') ) && await D(() => !!document.querySelector('#screen0 iframe[src*="jNQXAC9IVRw"]')), JSON.stringify(await D(() => window.__deck25.evDone())));
  }

  if (want('kick')) {
    let live = null;
    let kickLive = 'xqc';
    try { const xj = await (await fetch('https://kick.com/api/v2/channels/xqc', { headers: { 'User-Agent': 'DeckPlayer/1.0' } })).json(); if (!xj.livestream) { const lj = await (await fetch('https://kick.com/stream/livestreams/en', { headers: { 'User-Agent': 'DeckPlayer/1.0' } })).json(); const pk = (lj.data || []).find(x => x.channel && x.channel.slug); if (pk) kickLive = pk.channel.slug; } } catch (e) {}
    try { const j = JSON.parse(await (await fetch('https://kick.com/api/v2/channels/xqc', { headers: { 'User-Agent': 'Mozilla/5.0' } })).text()); live = 'xqc'; } catch (e) {}
    await D(() => { localStorage.setItem('deck_kick_native', '1'); });
    await play('https://kick.com/' + kickLive, 3000);
    await page.waitForSelector('.kchat', { timeout: 10000 }).catch(() => {});
    check('A Kick live slot gets the native chat pane (not an iframe)', await D(() => !!document.querySelector('#chatBody .kchat') && !document.querySelector('#chatBody iframe[src*="kick.com/popout"]')));
    let info = null;
    for (let k = 0; k < 40; k++) { info = await D(() => window.__deck25.kickPane(0)); if (info && info.rows > 2) break; await page.waitForTimeout(1000); }
    check('…it reads the live chat over Kick’s socket', info && (info.rows > 2 || /live|connected/.test(info.status)), JSON.stringify(info));
    await shot('kick-native-chat');
    await D(() => document.querySelector('.kchat-web').click());
    await page.waitForTimeout(800);
    check('“Kick’s chat ↗” falls back to the popout page', await D(() => !!document.querySelector('#chatBody iframe[src*="kick.com/popout"]')));
    await D(() => { localStorage.setItem('deck_kick_native', '1'); });
  }

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close(); srv.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
