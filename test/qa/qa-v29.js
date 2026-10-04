// v29: icon/text spacing, find any channel from every search box, rules v2,
// ad muting, muted Twitch VOD parts, end actions, auto-theater, binge mode,
// per-item finish threshold, workspaces, stack / sidebar layouts, touch mode,
// merged live chat (Twitch + Kick + YouTube) with ping, chat pop-outs, and
// the searchable watch history. Live channels are picked at run time.
// Twitch search needs a Client-ID: only deck-settings.json (Client-ID/secret)
// is copied from the real profile — never sign-in tokens. Account-changing
// IPC is blocked. YouTube checks are skipped while YouTube rate-limits this
// network (its /sorry/ page).
// Usage: node test/qa/qa-v29.js   (network; DECK_EXE=… for the packaged build)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const OUT = path.join(PROJECT, 'test', 'output'); fs.mkdirSync(OUT, { recursive: true });
const PROFILE = path.join(__dirname, '.tmp-v29'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
try {
  const s = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA || '', 'Deck', 'deck-settings.json'), 'utf8'));
  if (s.twitchClientId) fs.writeFileSync(path.join(PROFILE, 'deck-settings.json'), JSON.stringify({ twitchClientId: s.twitchClientId, twitchClientSecret: s.twitchClientSecret || '' }));
} catch (e) {}
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d ? ' | ' + String(d).slice(0, 300) : '')); };
const skip = (n, why) => console.log('SKIP | ' + n + ' | ' + why);
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });
const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128 Safari/537.36', Accept: 'application/json,text/html' } }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res({ status: s.statusCode, loc: s.headers.location || '', body: b })); }).on('error', () => res({ status: 0, body: '' })));
const gql = async (q) => { try { return JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: q }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data; } catch (e) { return null; } };

(async () => {
  // ——— Pick live channels / VODs now ———
  const ts = await gql('{streams(first:5){edges{node{broadcaster{login} viewersCount game{name}}}}}');
  const TWN = ts.streams.edges[0].node; const TW = TWN.broadcaster.login;
  const kl = JSON.parse((await get('https://kick.com/stream/livestreams/en?page=1&limit=5&sort=desc')).body);
  const KK = (kl.data[0].channel && kl.data[0].channel.slug) || kl.data[0].slug;
  const tvs = await gql('{user(login:"xqc"){videos(first:30,type:ARCHIVE,sort:TIME){edges{node{id muteInfo{mutedSegmentConnection{nodes{offset duration}}}}}}}}');
  const twVods = tvs.user.videos.edges.map(e => e.node);
  const muted = twVods.find(v => v.muteInfo && v.muteInfo.mutedSegmentConnection && v.muteInfo.mutedSegmentConnection.nodes && v.muteInfo.mutedSegmentConnection.nodes.length);
  const kv = JSON.parse((await get('https://kick.com/api/v2/channels/xqc/videos')).body).filter(v => v.video && v.video.uuid).sort((a, b) => Date.parse(String(b.start_time).replace(' ', 'T')) - Date.parse(String(a.start_time).replace(' ', 'T')));
  const yt = await get('https://www.youtube.com/watch?v=QZzdxnQe3Yw');
  const YT_OK = yt.status === 200 && !/\/sorry\//.test(yt.loc);
  let YTLIVE = null;
  if (YT_OK) { const r = await get('https://www.youtube.com/results?search_query=live&sp=EgJAAQ%3D%3D'); YTLIVE = (r.body.match(/"videoId":"([A-Za-z0-9_-]{11})"/) || [])[1] || null; }
  console.log('live: twitch=' + TW + ' (' + (TWN.game && TWN.game.name) + ') kick=' + KK + ' | muted VOD=' + (muted && muted.id) + ' | YouTube ' + (YT_OK ? 'ok, live=' + YTLIVE : 'rate-limited → YouTube checks skipped'));

  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const exe = process.env.DECK_EXE;
  const app = await electron.launch({ executablePath: exe || path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: exe ? ['--user-data-dir=' + PROFILE] : ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  await app.evaluate(({ ipcMain }) => { ['twitch-follow', 'twitch-unfollow', 'youtube-subscribe', 'youtube-unsubscribe', 'web-follow', 'web-login', 'twitch-send', 'youtube-send'].forEach(ch => { try { ipcMain.removeHandler(ch); ipcMain.handle(ch, () => ({ ok: false, error: 'blocked in test' })); } catch (e) {} }); });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1600, height: 950 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap/.test(e.message)) errs.push(e.message); });
  const setSlot = (i) => page.evaluate((i) => { const s = document.getElementById('slotPicker'); s.value = String(i); s.dispatchEvent(new Event('change')); }, i);
  const play = async (i, url, wait) => { await setSlot(i); await page.fill('#urlInput', url); await page.click('button.load'); await page.waitForTimeout(wait || 2500); };
  const msg = () => page.evaluate(() => document.getElementById('errorLine').textContent);

  // ——— 1. Icons + text spacing ———
  await page.click('#moreBtn'); await page.waitForTimeout(400);
  const mm = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('#moreMenu .menu-section button')].filter(b => b.offsetParent && !b.classList.contains('search-hidden'));
    const noIcon = btns.filter(b => !b.querySelector('.dk-ic')).map(b => b.id || b.textContent.trim());
    const gaps = btns.map(b => { const ic = b.querySelector('.dk-ic'); if (!ic) return null; const r = document.createRange(); const tn = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); if (!tn) return null; r.selectNodeContents(tn); return Math.round(r.getBoundingClientRect().left - ic.getBoundingClientRect().right); }).filter(x => x != null);
    // text start x per column
    const cols = {};
    btns.forEach(b => { const tn = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); if (!tn) return; const r = document.createRange(); r.selectNodeContents(tn); const col = Math.round(b.getBoundingClientRect().left); (cols[col] = cols[col] || []).push(Math.round(r.getBoundingClientRect().left)); });
    const spread = Object.values(cols).map(xs => Math.max(...xs) - Math.min(...xs));
    return { n: btns.length, noIcon, minGap: Math.min(...gaps), maxGap: Math.max(...gaps), spread };
  });
  check('More menu: every action has an icon', mm.n > 20 && mm.noIcon.length === 0, JSON.stringify(mm.noIcon));
  check('More menu: even gap between icon and text (6–12px)', mm.minGap >= 6 && mm.maxGap <= 12, mm.minGap + '…' + mm.maxGap + 'px');
  check('More menu: labels in a column start at the same x', mm.spread.every(s => s <= 1), JSON.stringify(mm.spread));
  await page.keyboard.press('Escape');
  const hdr = await page.evaluate(() => ['layoutToggle', 'mixerToggle', 'focusToggle', 'chatToggle', 'settingsBtn', 'pinToggle'].map(id => { const b = document.getElementById(id); const ic = b && b.querySelector('.dk-ic'); const tn = b && [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); if (!ic || !tn) return id + ':missing'; const r = document.createRange(); r.selectNodeContents(tn); return Math.round(r.getBoundingClientRect().left - ic.getBoundingClientRect().right); }));
  check('Header buttons: icon + gap', hdr.every(g => typeof g === 'number' && g >= 5 && g <= 12), JSON.stringify(hdr));
  // A toggle that rewrites its label gets its icon back at once.
  await page.click('#chatToggle'); await page.waitForTimeout(250);
  const chatIc = await page.evaluate(() => !!document.querySelector('#chatToggle .dk-ic'));
  await page.click('#chatToggle'); await page.waitForTimeout(250);
  check('Toggles keep their icon after relabelling (Hide/Show chat)', chatIc && await page.evaluate(() => !!document.querySelector('#chatToggle .dk-ic')));

  // ——— 2. Find any channel from every search ———
  await page.click('#urlInput'); await page.fill('#urlInput', ''); await page.type('#urlInput', 'xqc', { delay: 40 });
  await page.waitForFunction(() => document.querySelectorAll('#urlSuggest .us-chan').length > 0, null, { timeout: 30000 }).catch(() => {});
  const us = await page.evaluate(() => [...document.querySelectorAll('#urlSuggest .us-chan')].map(r => ({ url: r.dataset.url, plat: (r.querySelector('.us-kind .dk-plat') || { getAttribute: () => '' }).getAttribute('class').replace(/.*dk-plat-(\w+).*/, '$1'), title: r.querySelector('.us-title').textContent })));
  check('URL bar: typing a name lists channels (Kick' + (YT_OK ? ' + YouTube' : '') + ')', us.length >= 2 && us.some(r => r.plat === 'kick') && (!YT_OK || us.some(r => r.plat === 'youtube')), JSON.stringify(us.slice(0, 4)));
  // ↓ to the first channel row + Enter plays it
  const firstChanIdx = await page.evaluate(() => { const r = document.querySelector('#urlSuggest .us-chan'); return r ? +r.dataset.i : -1; });
  for (let k = 0; k <= firstChanIdx; k++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter'); await page.waitForTimeout(2500);
  const s0 = await page.evaluate(() => { const s = window.__deck25.slotParsedId(0); return document.getElementById('urlInput').value; });
  check('URL bar: ↓ + Enter on a channel plays it', /kick\.com\/|youtube\.com\/|twitch\.tv\//.test(s0) && s0 === us[0].url, s0 + ' vs ' + us[0].url);
  // Palette
  await page.keyboard.press('Control+k'); await page.waitForTimeout(200);
  await page.fill('#paletteInput', 'xqc');
  await page.waitForFunction(() => [...document.querySelectorAll('#paletteList .palette-item')].some(r => /^Play channel: /.test(r.textContent.trim())), null, { timeout: 20000 }).catch(() => {});
  const pal = await page.evaluate(() => [...document.querySelectorAll('#paletteList .palette-item')].map(r => r.textContent.trim()).filter(t => /^(Play channel|VOD browser|Add to favorites): /.test(t)));
  check('Ctrl+K: channel results (play / VOD browser / favorite)', pal.some(t => /^Play channel: /.test(t)) && pal.some(t => /^VOD browser: /.test(t)), JSON.stringify(pal.slice(0, 4)));
  await page.keyboard.press('Escape');
  // Library search
  await page.fill('#librarySearch', 'xqc');
  await page.waitForFunction(() => document.querySelectorAll('#libChanSearch .dk-chan-row').length > 0, null, { timeout: 30000 }).catch(() => {});
  const lib = await page.evaluate(() => ({ rows: document.querySelectorAll('#libChanSearch .dk-chan-row').length, plats: [...new Set([...document.querySelectorAll('#libChanSearch .dk-chan-plat .dk-plat')].map(s => s.getAttribute('class').replace(/.*dk-plat-(\w+).*/, '$1')))] }));
  check('Library search: channels outside your library, with platform marks', lib.rows >= 3 && lib.plats.indexOf('kick') >= 0, JSON.stringify(lib));
  const starred = await page.evaluate(() => { const r = [...document.querySelectorAll('#libChanSearch .dk-chan-row')].find(x => /Kick/.test(x.textContent)); r.querySelector('[data-act="star"]').click(); return JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]').map(f => f.url); });
  check('Library search: ★ adds the channel to favorites', starred.some(u => /kick\.com\//.test(u)), JSON.stringify(starred));
  await page.evaluate(() => { const r = [...document.querySelectorAll('#libChanSearch .dk-chan-row')].find(x => /Kick/.test(x.textContent)); r.querySelector('[data-act="vods"]').click(); });
  await page.waitForSelector('#vodBrowser.open', { timeout: 8000 }).catch(() => {});
  check('Library search: the film button opens its VODs', await page.evaluate(() => { const v = document.getElementById('vodBrowser'); return !!v && v.classList.contains('open') && /kick/.test(v.querySelector('.vb-chan').innerHTML); }));
  await page.click('#vodBrowser .vb-title'); await page.keyboard.press('Escape');
  await page.fill('#librarySearch', '');
  // Live dashboard filter
  await page.evaluate(() => document.getElementById('liveDashBtn').click()); await page.waitForTimeout(500);
  await page.fill('#dashFilterInput', 'xqc');
  await page.waitForFunction(() => document.querySelectorAll('#dashChanSearch .dk-chan-row').length > 0, null, { timeout: 30000 }).catch(() => {});
  check('Live dashboard filter: finds channels you do not follow yet', await page.evaluate(() => document.querySelectorAll('#dashChanSearch .dk-chan-row').length) >= 2);
  await page.evaluate(() => document.getElementById('liveDashBtn').click());

  // ——— 3. Rules v2 ———
  const game = (TWN.game && TWN.game.name) || '';
  await page.evaluate(({ TW }) => { const f = JSON.parse(localStorage.getItem('deck_favorites_v1') || '[]'); f.unshift({ url: 'https://www.twitch.tv/' + TW, label: 'Twitch · ' + TW }); localStorage.setItem('deck_favorites_v1', JSON.stringify(f)); }, { TW });
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(1500);
  await page.evaluate(() => window.__deck25.run('/layout 4'));
  const info = await page.evaluate((u) => window.__deck25.ruleInfo(u), 'https://www.twitch.tv/' + TW);
  check('Rules v2: live info (viewers + game) without Twitch sign-in', info.live && info.viewers > 0 && !!info.game, JSON.stringify(info));
  await page.click('#settingsBtn'); await page.waitForTimeout(300);
  await page.selectOption('#rulePlatform', 'twitch'); await page.fill('#ruleChannel', ''); await page.fill('#ruleGame', game.slice(0, 6)); await page.fill('#ruleViewers', '999999999'); await page.selectOption('#ruleSlot', '3');
  await page.click('#ruleAddBtn');
  await page.fill('#ruleGame', game.slice(0, 6)); await page.fill('#ruleViewers', '10'); await page.selectOption('#ruleSlot', '2');
  await page.click('#ruleAddBtn');
  const rl = await page.evaluate(() => [...document.querySelectorAll('#rulesList .sc-label')].map(x => x.textContent));
  check('Rules v2: "if any twitch favorite is live and game=… and viewers>N → slot"', rl.length === 2 && /any twitch favorite/.test(rl[1]) && /game=/.test(rl[1]) && /viewers>10/.test(rl[1]) && /slot 2/.test(rl[1]), JSON.stringify(rl));
  await page.evaluate(() => window.__deck25.evalRules()); await page.waitForTimeout(3000);
  const fired = await page.evaluate(() => ({ s2: window.__deck25.slotUrl(2), status: document.getElementById('rulesStatus').textContent }));
  const s1url = String(await page.evaluate(() => window.__deck25.slotUrl(1)));
  check('Rules v2: matching rule opened the channel in slot 2; the viewers>999999999 rule did not', /Fired 1/.test(fired.status) && new RegExp(TW, 'i').test(s1url) && !fired.s2, JSON.stringify(fired) + ' ' + s1url);
  await page.keyboard.press('Escape');

  // ——— 4. Ads muted in the players ———
  await play(0, 'https://www.twitch.tv/' + TW, 9000);
  let st = await page.evaluate(() => window.deck.adStatus());
  const twF = st.frames.filter(f => /player\.twitch\.tv/.test(f.url));
  check('Ad muting runs in the Twitch player', st.enabled && twF.length >= 1 && twF.every(f => f.watch), JSON.stringify(st.frames));
  const tf = page.frames().find(f => /player\.twitch\.tv/.test(f.url()));
  if (tf) {
    const before = await tf.evaluate(() => { const v = document.querySelector('video'); return v ? v.muted : null; });
    await tf.evaluate(() => { const d = document.createElement('div'); d.setAttribute('data-a-target', 'video-ad-label'); d.id = 'deckFakeAd'; document.body.appendChild(d); });
    await page.waitForTimeout(1200);
    const during = await tf.evaluate(() => { const v = document.querySelector('video'); return v ? v.muted : null; });
    await tf.evaluate(() => document.getElementById('deckFakeAd').remove());
    await page.waitForTimeout(1200);
    const after = await tf.evaluate(() => { const v = document.querySelector('video'); return v ? v.muted : null; });
    check('An ad mutes the player; its sound returns afterwards', during === true && after === before, JSON.stringify({ before, during, after }));
  } else check('An ad mutes the player', false, 'no Twitch player frame');
  await page.evaluate(() => { localStorage.setItem('deck_ad_mute', '0'); window.deck.setAdMute(false); }); await page.waitForTimeout(300);
  st = await page.evaluate(() => window.deck.adStatus());
  check('Turning it off in Settings stops it', !st.enabled && st.frames.filter(f => /twitch/.test(f.url)).every(f => !f.watch), JSON.stringify(st.frames));
  await page.evaluate(() => { localStorage.setItem('deck_ad_mute', '1'); window.deck.setAdMute(true); });

  // ——— 5. Muted parts of Twitch VODs ———
  if (muted) {
    const seg = muted.muteInfo.mutedSegmentConnection.nodes[0];
    const segs = await page.evaluate((v) => window.__deck25.mutedSegs(v), muted.id);
    check('Muted segments of a Twitch VOD are known', Array.isArray(segs) && segs.length >= 1 && segs[0].offset === seg.offset, JSON.stringify(segs.slice(0, 2)));
    await play(0, 'https://www.twitch.tv/videos/' + muted.id, 2000);
    await page.waitForFunction(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c && c._twReady; }, null, { timeout: 30000 }).catch(() => {});
    // Wait until it actually plays (a muted part at 0:00 is skipped on its own).
    await page.evaluate(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); c._twPlayer.play(); });
    await page.waitForFunction(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c._twPlayer.getCurrentTime() > 0.5; }, null, { timeout: 30000 }).catch(() => {});
    await page.evaluate((o) => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); if (c._twPlayer.getCurrentTime() < o + 1) c._twPlayer.seek(o + 1); }, seg.offset);
    await page.waitForFunction((end) => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c._twPlayer.getCurrentTime() >= end - 1; }, seg.offset + seg.duration, { timeout: 15000 }).catch(() => {});
    const t = await page.evaluate(() => { const c = document.querySelector('.screen-frame[data-slot="0"] .twapi-wrap'); return c._twPlayer.getCurrentTime(); });
    check('Playing into a muted part skips past it', t >= seg.offset + seg.duration - 1, 'at ' + Math.round(t) + 's, muted ' + seg.offset + '–' + (seg.offset + seg.duration) + ' · ' + await msg());
  } else skip('Muted Twitch VOD parts', 'no muted VOD found in the last 30');

  // ——— 6. When something ends ———
  await play(1, 'https://kick.com/xqc/videos/' + kv[0].video.uuid, 2500);
  await page.evaluate(() => localStorage.setItem('deck_end_action', 'close'));
  await page.evaluate(() => window.__deck25.endAction(1, false)); await page.waitForTimeout(500);
  check('End action "close the slot"', (await page.evaluate(() => window.__deck25.slotUrl(1))) === null, await msg());
  await page.evaluate(() => localStorage.setItem('deck_end_action', 'next'));
  await play(1, 'https://kick.com/xqc/videos/' + kv[0].video.uuid, 2000);
  await page.evaluate((u) => { window.__deck25.queueClear(); window.__deck25.queueAdd(u, 'next VOD'); }, 'https://kick.com/xqc/videos/' + kv[1].video.uuid);
  await page.evaluate(() => window.__deck25.endAction(1, false)); await page.waitForTimeout(1500);
  const nextLabel = String(await page.evaluate(() => window.__deck25.slotUrl(1)));
  check('End action "next in the Media queue" plays the queued VOD in that slot', nextLabel.indexOf(kv[1].video.uuid) >= 0, nextLabel);
  await page.evaluate(() => localStorage.setItem('deck_end_action', 'loop'));
  const before3 = await page.evaluate(() => window.__deck25.slotUrl(1));
  const looped = await page.evaluate(() => window.__deck25.endAction(1, false));
  check('End action "loop" replays the same VOD', looped === true && (await page.evaluate(() => window.__deck25.slotUrl(1))) === before3, before3);
  await page.evaluate(() => localStorage.setItem('deck_end_action', 'default'));
  check('Default end action leaves the usual queue / series behaviour', await page.evaluate(() => window.__deck25.endAction(1, false)) === false);

  // ——— 7. Theater when one favorite is live ———
  await page.evaluate(({ TW }) => { localStorage.setItem('deck_auto_theater', '1'); localStorage.setItem('deck_favorites_v1', JSON.stringify([{ url: 'https://www.twitch.tv/' + TW, label: 'Twitch · ' + TW }, { url: 'https://kick.com/xqc', label: 'Kick · xqc' }])); }, { TW });
  await page.reload(); await page.waitForSelector('#pinToggle'); await page.waitForTimeout(4000);   // let the session restore finish
  await page.evaluate(() => window.__deck25.run('/clear')); await page.waitForTimeout(800);
  await page.evaluate(({ TW }) => { window.__deck25.liveStatus('https://www.twitch.tv/' + TW, 'on'); window.__deck25.liveStatus('https://kick.com/xqc', 'off'); }, { TW });
  const at = await page.evaluate(() => window.__deck25.autoTheater()); await page.waitForTimeout(2500);
  const th = await page.evaluate(() => ({ body: document.body.classList.contains('slot-theater'), s0: document.querySelector('.screen-frame[data-slot="0"] .slot-label').getAttribute('title') }));
  check('Exactly one favorite live → it plays in theater', at && th.body && new RegExp(TW, 'i').test(th.s0 || ''), JSON.stringify({ at, th }));
  await page.evaluate(() => { window.__deck25.liveStatus('https://kick.com/xqc', 'on'); window.__deck25.autoTheater(); }); await page.waitForTimeout(500);
  check('…and theater ends when a second favorite goes live', !(await page.evaluate(() => document.body.classList.contains('slot-theater'))));
  await page.evaluate(() => localStorage.setItem('deck_auto_theater', '0'));

  // ——— 8. Binge mode ———
  const k3 = kv.slice(3, 6).map(v => 'https://kick.com/xqc/videos/' + v.video.uuid);
  const kn = await page.evaluate((u) => window.__deck25.bingeNext(u), k3[2]);
  check('Binge: the next Kick VOD after one is the newer one', kn && kn.url === k3[1], JSON.stringify(kn));
  const tn = await page.evaluate((u) => window.__deck25.bingeNext(u), 'https://www.twitch.tv/videos/' + twVods[2].id);
  check('Binge: the next Twitch VOD after one is the newer one', tn && tn.url === 'https://www.twitch.tv/videos/' + twVods[1].id, JSON.stringify(tn));
  await page.evaluate(() => window.__deck25.queueClear());
  await page.evaluate(async (k) => { await window.__deck25.bingeNote(k[2]); await window.__deck25.bingeNote(k[1]); }, k3);
  await page.waitForTimeout(1500);
  const bq = await page.evaluate(() => window.__deck25.queueUrls());
  check('Binge: two Kick VODs in a row from xqc → the next one is queued', bq.some(u => u === k3[0]) && /Binge mode/.test(await msg()), JSON.stringify(bq) + ' ' + await msg());

  // ——— 9. Finish threshold per item ———
  const A = 'https://www.twitch.tv/videos/' + twVods[3].id, B = 'https://www.twitch.tv/videos/' + twVods[4].id;
  await page.evaluate(({ A, B }) => {
    const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}');
    m[A] = { first: Date.now() - 1e6, last: Date.now(), max: 600, dur: 1000, label: 'A' };
    m[B] = { first: Date.now() - 1e6, last: Date.now(), max: 600, dur: 1000, label: 'B' };
    localStorage.setItem('deck_watched_v1', JSON.stringify(m));
    localStorage.setItem('deck_finish_overrides_v1', JSON.stringify({ [A]: 55 }));
  }, { A, B });
  const fp = await page.evaluate(({ A, B }) => ({ a: window.__deck25.finishPct(A), b: window.__deck25.finishPct(B), aW: window.__deck25.isWatched(A), bW: window.__deck25.isWatched(B) }), { A, B });
  check('Finish threshold per item: 55% for one VOD (60% watched → finished), default for others', fp.a === 55 && fp.aW.watched === true && fp.b === 95 && fp.bW.watched === false, JSON.stringify(fp));

  // ——— 10. Workspaces ———
  await page.evaluate(() => { window.__deck25.run('/layout 2'); window.__deck25.arrange('stack'); window.__deck25.chatWidth(410); window.__deck25.chatSnap('left'); });
  const wsBefore = await page.evaluate(async () => { await window.__deck25.saveWorkspace('QA workspace'); return window.__deck25.workspaces().find(w => w.name === 'QA workspace'); });
  check('Workspace saves chat position + arrangement with the slots', wsBefore && wsBefore.ws && wsBefore.ws.arrange === 'stack' && wsBefore.ws.chatSnap === 'left' && wsBefore.ws.chatWidth === 410, JSON.stringify(wsBefore && wsBefore.ws));
  await page.evaluate(() => { window.__deck25.arrange('grid'); window.__deck25.chatSnap('right'); window.__deck25.chatWidth(300); });
  await page.evaluate(() => window.__deck25.loadWorkspace('QA workspace')); await page.waitForTimeout(2000);
  const wsAfter = await page.evaluate(() => ({ arrange: window.__deck25.arrange(), left: document.getElementById('stage').classList.contains('snap-chat-left'), width: getComputedStyle(document.documentElement).getPropertyValue('--chat-width').trim(), label: document.getElementById('presetsBtn').textContent }));
  check('Loading the workspace restores them', wsAfter.arrange === 'stack' && wsAfter.left && wsAfter.width === '410px' && /Workspaces/.test(wsAfter.label), JSON.stringify(wsAfter));

  // ——— 11. Vertical stack / sidebar ———
  await page.evaluate(() => { window.__deck25.run('/layout 4'); window.__deck25.arrange('stack'); }); await page.waitForTimeout(400);
  const stk = await page.evaluate(() => [...document.querySelectorAll('.screen-frame')].filter(f => f.offsetParent).map(f => { const r = f.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }));
  check('Vertical stack: 4 slots in one column', stk.length === 4 && stk.every(r => Math.abs(r[0] - stk[0][0]) < 2) && stk[1][1] > stk[0][1] && stk[3][1] > stk[2][1], JSON.stringify(stk));
  await page.evaluate(() => window.__deck25.arrange('sidebar')); await page.waitForTimeout(400);
  const sb = await page.evaluate(() => [...document.querySelectorAll('.screen-frame')].filter(f => f.offsetParent).map(f => { const r = f.getBoundingClientRect(); return { main: f.classList.contains('lay-main'), x: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height) }; }));
  const main = sb.find(s => s.main), rest = sb.filter(s => !s.main);
  check('Sidebar: the active slot big, the rest in a column beside it', main && rest.length === 3 && rest.every(r => r.x > main.x + main.w - 5 && r.w < main.w), JSON.stringify(sb));
  await page.screenshot({ path: path.join(OUT, 'v29-sidebar.png') });
  await page.click('#layoutToggle'); await page.waitForTimeout(300);
  check('Layout popup offers Grid / Stack / Sidebar', await page.evaluate(() => document.querySelectorAll('.slot-popup .lay-arrange button').length === 3));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__deck25.arrange('grid'));

  // ——— 12. Touch mode ———
  await page.evaluate(() => window.__deck25.touch('on'));
  await page.click('#moreBtn'); await page.waitForTimeout(300);
  const th2 = await page.evaluate(() => ({ on: document.documentElement.classList.contains('touch-mode'), minH: Math.min(...[...document.querySelectorAll('#moreMenu .menu-section button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect().height)), hdr: Math.min(...['settingsBtn', 'pinToggle'].map(id => document.getElementById(id).getBoundingClientRect().height)) }));
  check('Touch mode: 40px+ targets', th2.on && th2.minH >= 40 && th2.hdr >= 40, JSON.stringify(th2));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__deck25.touch('off'));

  // ——— 13. All chats merged (live) + ping ———
  await page.evaluate(() => window.__deck25.run('/layout 4'));
  await play(0, 'https://www.twitch.tv/' + TW, 1500);
  await play(1, 'https://kick.com/' + KK, 1500);
  if (YT_OK && YTLIVE) await play(2, 'https://www.youtube.com/watch?v=' + YTLIVE, 1500);
  await page.evaluate(() => { localStorage.setItem('deck_chat_view', 'merged'); });
  await page.evaluate(() => { const b = document.getElementById('chatAllToggle'); for (let k = 0; k < 3 && !/merged/.test(b.textContent); k++) b.click(); });
  await page.evaluate(() => document.body.classList.add('chat-filters-open'));
  await page.fill('#cfHi', 'a'); await page.dispatchEvent('#cfHi', 'change');
  await page.waitForFunction(() => { const s = new Set([...document.querySelectorAll('#vodMerged .dk-ac-row .dk-ac-tag .dk-plat')].map(x => x.getAttribute('class'))); return document.querySelectorAll('#vodMerged .dk-ac-row').length >= 5 && [...s].some(c => /twitch/.test(c)) && [...s].some(c => /kick/.test(c)); }, null, { timeout: 45000 }).catch(() => {});
  const mc = await page.evaluate(() => ({ rows: document.querySelectorAll('#vodMerged .dk-ac-row').length, plats: [...new Set([...document.querySelectorAll('#vodMerged .dk-ac-row .dk-ac-tag .dk-plat')].map(x => x.getAttribute('class').replace(/.*dk-plat-(\w+).*/, '$1')))], srcs: [...document.querySelectorAll('#vodMerged .dk-ac-src')].map(s => s.textContent), lc: window.__deck25.liveChat() }));
  check('Merged chat: Twitch + Kick live messages in one timeline with platform marks', mc.rows >= 5 && mc.plats.indexOf('twitch') >= 0 && mc.plats.indexOf('kick') >= 0, JSON.stringify({ rows: mc.rows, plats: mc.plats, srcs: mc.srcs }));
  if (YT_OK && YTLIVE) {
    await page.waitForFunction(() => [...document.querySelectorAll('#vodMerged .dk-ac-tag .dk-plat')].some(x => /youtube/.test(x.getAttribute('class'))), null, { timeout: 45000 }).catch(() => {});
    check('Merged chat: YouTube live messages too', await page.evaluate(() => [...document.querySelectorAll('#vodMerged .dk-ac-tag .dk-plat')].some(x => /youtube/.test(x.getAttribute('class')))), JSON.stringify(await page.evaluate(() => window.__deck25.liveChat()['2'])));
  } else skip('Merged chat: YouTube live messages', 'YouTube rate-limited');
  check('Highlight words mark messages and ping', await page.evaluate(() => document.querySelectorAll('#vodMerged .vc-hl').length) > 0 && await page.evaluate(() => window.__deck25.pingCount()) >= 1, 'pings=' + await page.evaluate(() => window.__deck25.pingCount()));
  await page.fill('#chatSearch', 'zzzqqqxxnotaword'); await page.dispatchEvent('#chatSearch', 'input'); await page.waitForTimeout(700);
  check('Chat search filters the merged timeline', await page.evaluate(() => document.querySelectorAll('#vodMerged .dk-ac-row').length) === 0);
  await page.fill('#chatSearch', ''); await page.dispatchEvent('#chatSearch', 'input');
  await page.screenshot({ path: path.join(OUT, 'v29-merged-chat.png') });

  // ——— 14. Chat pop-out per slot, always on top ———
  const pr = await page.evaluate(() => window.__deck25.popout(1, true));
  await page.waitForTimeout(2500);
  let pl = await page.evaluate(() => window.deck.chatPopoutList());
  check('Pop out a slot’s chat, always on top', pr && pr.ok && pl.length === 1 && pl[0].onTop && /kick\.com\/popout\//.test(pl[0].url), JSON.stringify(pl));
  const pr2 = await page.evaluate(() => window.__deck25.popout(0, false));
  await page.waitForTimeout(1500);
  pl = await page.evaluate(() => window.deck.chatPopoutList());
  check('Each slot gets its own window (Twitch popout chat, not on top)', pl.length === 2 && pl.some(p => /twitch\.tv\/popout\//.test(p.url) && !p.onTop), JSON.stringify(pl));
  const tg = await page.evaluate((k) => window.deck.chatPopoutTop(k), pl.find(p => /twitch/.test(p.url)).key);
  check('The window’s “On top” toggle works', tg.ok && tg.onTop === true, JSON.stringify(tg));
  await page.evaluate(() => window.deck.chatPopoutClose());

  // ——— 15. Watch history search ———
  await page.evaluate(() => {
    const d = 86400000, now = Date.now();
    const m = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}');
    m['yt:aaaaaaaaaaa'] = { first: now - 2 * d, last: now - 2 * d, max: 300, dur: 400, label: 'Chess opening deep dive' };
    m['https://www.twitch.tv/videos/111111111'] = { first: now - 40 * d, last: now - 40 * d, max: 7000, dur: 7200, label: 'Old Twitch marathon', done: true };
    m['https://kick.com/xqc/videos/00000000-0000-0000-0000-000000000000'] = { first: now - 1 * d, last: now - 1 * d, max: 3000, dur: 9000, label: 'Kick react stream' };
    localStorage.setItem('deck_watched_v1', JSON.stringify(m));
  });
  const H = (f) => page.evaluate((f) => window.__deck25.history(Object.assign({ q: '', date: 'all', plat: 'all', dur: 'any', status: 'any', sort: 'recent' }, f)), f);
  const hAll = await H({});
  const hTw = await H({ plat: 'twitch' });
  const h7 = await H({ date: '7d' });
  const hLong = await H({ dur: 'long' });
  const hQ = await H({ q: 'chess' });
  const hDone = await H({ status: 'done' });
  check('History: everything watched is listed', hAll.length >= 5, hAll.length + ' items');
  check('History: filter by platform', hTw.length >= 1 && hTw.every(x => x.plat === 'twitch'), JSON.stringify(hTw.map(x => x.title)));
  check('History: filter by date (7 days)', h7.every(x => x.last > Date.now() - 7 * 86400000) && !h7.some(x => /Old Twitch/.test(x.title)), JSON.stringify(h7.map(x => x.title)));
  check('History: filter by length (> 1 h)', hLong.length >= 2 && hLong.every(x => x.dur > 3600), JSON.stringify(hLong.map(x => x.title)));
  check('History: search by title', hQ.length === 1 && /Chess/.test(hQ[0].title), JSON.stringify(hQ.map(x => x.title)));
  check('History: finished only', hDone.length >= 1 && hDone.every(x => x.done), JSON.stringify(hDone.map(x => x.title)));
  const shown = await page.evaluate(() => window.__deck25.historyOpen({ q: '', date: 'all', plat: 'all', dur: 'any', status: 'any', sort: 'recent' }));
  const hsLay = await page.evaluate(() => { const f = document.querySelector('#histSearchModal .hs-filters'); const ch = [...f.children].filter(c => !c.hidden); const tops = ch.map(c => Math.round(c.getBoundingClientRect().top)); return { lines: new Set(tops).size, width: Math.round(f.getBoundingClientRect().width) }; });
  check('History window: rows shown, filters laid out in a row (not stacked)', shown >= 5 && hsLay.lines <= 2, JSON.stringify(Object.assign({ shown }, hsLay)));
  await page.screenshot({ path: path.join(OUT, 'v29-history.png') });
  await page.keyboard.press('Escape');

  check('No page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
  await app.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log('\n==== ' + results.filter(Boolean).length + '/' + results.length + ' passed ====');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} process.exit(1); });
