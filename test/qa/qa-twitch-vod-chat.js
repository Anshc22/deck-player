// Twitch VOD chat replay loads (it used to show "Chat unavailable (HTTP 400)"
// because Twitch rejects comment reads made with an app's own Client-ID).
// Runs twice: a fresh profile with no Twitch setup, and one with the
// Client-ID / secret from the real settings (only deck-settings.json is
// copied — never sign-in tokens). Seeks to check the replay follows.
// Usage: node test/qa/qa-twitch-vod-chat.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });

async function run(label, withCreds, vid) {
  const PROFILE = path.join(__dirname, '.tmp-twvodchat-' + (withCreds ? 'id' : 'fresh'));
  fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
  if (withCreds) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json'), 'utf8'));
      if (!s.twitchClientId) { console.log('SKIP | ' + label + ' | no Twitch Client-ID in the real settings'); return; }
      fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify({ twitchClientId: s.twitchClientId, twitchClientSecret: s.twitchClientSecret || '' }));
    } catch (e) { console.log('SKIP | ' + label + ' | no real settings'); return; }
  }
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1200);
  await page.fill('#urlInput', 'https://www.twitch.tv/videos/' + vid); await page.click('button.load');
  const panel = () => page.evaluate(() => { const b = document.getElementById('chatBody'); return { rows: b ? b.querySelectorAll('.vc-row').length : 0, text: b ? b.textContent.replace(/\s+/g, ' ').slice(0, 160) : '' }; });
  await page.waitForFunction(() => { const b = document.getElementById('chatBody'); return b && (b.querySelectorAll('.vc-row').length >= 3 || /Chat unavailable/.test(b.textContent)); }, null, { timeout: 60000 }).catch(() => {});
  let p = await panel();
  check(label + ': chat replay shows messages (no "Chat unavailable")', p.rows >= 3 && !/Chat unavailable/.test(p.text), JSON.stringify(p));
  // Seek ~10 minutes in: the replay follows
  await page.waitForFunction(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c && c._twReady; }, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); if (c && c._twPlayer) { c._twPlayer.seek(600); c._twPlayer.play(); } });
  await page.waitForFunction(() => [...document.querySelectorAll('#chatBody .vc-t')].some(t => /^(9|10|11):\d\d$/.test(t.textContent.trim())), null, { timeout: 40000 }).catch(() => {});
  const ts = await page.evaluate(() => [...document.querySelectorAll('#chatBody .vc-t')].slice(-3).map(t => t.textContent.trim()));
  check(label + ': after seeking to 10:00 the replay shows messages from there', ts.some(t => /^(9|10|11):\d\d$/.test(t)), JSON.stringify(ts));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
}

(async () => {
  const d = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{user(login:"xqc"){videos(first:1,type:ARCHIVE){edges{node{id}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' }));
  const vid = d.data.user.videos.edges[0].node.id;
  console.log('VOD: https://www.twitch.tv/videos/' + vid);
  await run('No Twitch setup', false, vid);
  await run('With your Client-ID', true, vid);
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
