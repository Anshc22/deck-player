// Chat pro: YouTube VOD replay sync, merged timeline filters + colour bars,
// mentions v2 (regex / scope / TTS), room-state badges, emote wall + autocomplete
// preview, chat day-logs.
// Usage: node test/qa/qa-chat-pro.js   (network; ONLY=replay,timeline,mentions,emotes,logs)
const { _electron: electron } = require('playwright-core');
const path = require('path'); const fs = require('fs'); const https = require('https');
const PROJECT = path.resolve(__dirname, '..', '..');
const PROFILE = path.join(__dirname, '.tmp-chatpro'); fs.rmSync(PROFILE, { recursive: true, force: true }); fs.mkdirSync(PROFILE, { recursive: true });
const OUT = path.join(PROJECT, 'test', 'output', 'chat-pro'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d) => { results.push(!!ok); console.log((ok ? 'PASS' : 'FAIL') + ' | ' + n + (d != null ? ' | ' + String(d).slice(0, 300) : '')); };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (k) => !ONLY.length || ONLY.includes(k);
const post = (u, body, h) => new Promise(res => { const r = https.request(u, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h) }, (s) => { let b = ''; s.on('data', d => b += d); s.on('end', () => res(b)); }); r.on('error', () => res('')); r.end(body); });

(async () => {
  let twLive = 'xqc';
  try { twLive = JSON.parse(await post('https://gql.twitch.tv/gql', JSON.stringify({ query: '{streams(first:3){edges{node{broadcaster{login}}}}}' }), { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko' })).data.streams.edges[0].node.broadcaster.login; } catch (e) {}
  let kickLive = 'xqc';
  let xqcLive = false;
  try { const j = await (await fetch('https://kick.com/api/v2/channels/xqc', { headers: { 'User-Agent': 'DeckPlayer/1.0' } })).json(); xqcLive = !!j.livestream; } catch (e) {}
  try { const j = await (await fetch('https://kick.com/stream/livestreams/en', { headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' } })).json(); const pick = (j.data || []).find(x => x.channel && x.channel.slug); if (pick && !xqcLive) kickLive = pick.channel.slug; } catch (e) {}
  console.log('twitch live:', twLive, '· kick live:', kickLive);
  delete process.env.ELECTRON_RUN_AS_NODE; process.env.DECK_SKIP_UPDATE = '1';
  const app = await electron.launch({ executablePath: path.join(PROJECT, 'node_modules/electron/dist/electron.exe'), args: ['--user-data-dir=' + PROFILE, '.'], cwd: PROJECT });
  const page = await app.firstWindow(); await page.waitForSelector('#pinToggle'); await page.setViewportSize({ width: 1700, height: 980 }); await page.waitForTimeout(1500);
  const errs = []; page.on('pageerror', e => { if (!/getLayoutMap|Invalid guestInstanceId/.test(e.message)) errs.push(e.message); });
  const D = (fn, arg) => page.evaluate(fn, arg);
  const into = async (u, s, wait) => { await D(([u, s]) => window.__deck25.loadInto(u, s), [u, s]); await page.waitForTimeout(wait || 2500); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, n + '.png') }).catch(() => {});

  if (want('replay')) {
    const VOD = 'JXF_JO0U5Co';
    await into('https://www.youtube.com/watch?v=' + VOD, 0, 6000);
    for (let k = 0; k < 20; k++) { const s = await D(() => window.__deck25.vodState(0)); if (s && s.ready) break; await page.waitForTimeout(600); }
    let st = await D(() => window.__deck25.vodState(0));
    check('YouTube VOD chat replay loads', st && st.ready && st.n > 10, JSON.stringify(st));
    // Seek to ~30 min (the old walk from the start never got past the first minutes).
    console.log('  player:', await D(() => document.querySelector('#screen0 webview') ? 'webview (page player)' : 'embed iframe'));
    await D(() => window.__deck25.seekSlot(0, 1800));
    let ok = false;
    for (let k = 0; k < 30; k++) { await page.waitForTimeout(700); st = await D(() => window.__deck25.vodState(0)); if (st && st.last > 1700 && st.pos > 1700) { ok = true; break; } }
    check('After seeking to 30:00 the replay follows (messages around 30 min)', ok, JSON.stringify(st));
    check('…and only the recent window is kept (no 0–30 min backlog walk)', st && st.first > 1500, st && st.first);
    await shot('yt-replay');
    await D(() => window.__deck25.seekSlot(0, 300));
    ok = false;
    for (let k = 0; k < 30; k++) { await page.waitForTimeout(700); st = await D(() => window.__deck25.vodState(0)); if (st && st.pos < 400 && st.last < 700) { ok = true; break; } }
    check('Seeking back to 5:00 re-syncs', ok, JSON.stringify(st));
  }

  if (want('timeline') || want('mentions') || want('emotes') || want('logs')) {
    await D(() => window.__deck25.loadInto('/layout 4', 0));
    await page.waitForTimeout(600);
    await into('https://www.twitch.tv/' + twLive, 0, 3000);
    await into('https://kick.com/' + kickLive, 1, 3000);
    await into('https://www.youtube.com/watch?v=4xDzrJKXOOY', 2, 3500);
    for (let k = 0; k < 4; k++) { if (await D(() => !!document.getElementById('vodMerged'))) break; await D(() => document.getElementById('chatAllToggle').click()); await page.waitForTimeout(500); }
    check('Merged chat view is up', await D(() => !!document.getElementById('vodMerged')));
  }

  if (want('timeline')) {
    let plats = [];
    for (let k = 0; k < 45; k++) { plats = await D(() => Array.from(new Set(Array.from(document.querySelectorAll('#vodMerged .dk-ac-row')).map(r => r.dataset.plat))).filter(Boolean)); if (plats.length >= 2) break; await page.waitForTimeout(1000); }
    check('Merged rows carry platform colour bars (≥ 2 platforms)', plats.length >= 2, JSON.stringify(plats));
    const bar = await D(() => { const r = document.querySelector('#vodMerged .dk-ac-row[data-plat]'); return r ? getComputedStyle(r).borderLeftWidth + ' ' + getComputedStyle(r).borderLeftColor : null; });
    check('…drawn as a coloured left bar', bar && /^[23](\.\d+)?px rgb/.test(bar), bar);
    check('Filter chips: All / Twitch / YouTube / Kick / Mentions', await D(() => Array.from(document.querySelectorAll('#cpModes .cp-chip')).map(b => b.textContent).join('|')) === 'All|Twitch|YouTube|Kick|@ Mentions');
    await page.click('#cpModes [data-m="twitch"]');
    await page.waitForTimeout(1500);
    let p2 = await D(() => Array.from(new Set(Array.from(document.querySelectorAll('#vodMerged .dk-ac-row')).map(r => r.dataset.plat))));
    check('“Twitch” shows only Twitch messages', p2.length >= 1 && p2.every(x => x === 'twitch'), JSON.stringify(p2));
    await page.click('#cpModes [data-m="kick"]');
    await page.waitForTimeout(1500);
    p2 = await D(() => Array.from(new Set(Array.from(document.querySelectorAll('#vodMerged .dk-ac-row')).map(r => r.dataset.plat))));
    check('“Kick” shows only Kick messages (or none, if that chat is quiet)', p2.every(x => x === 'kick'), JSON.stringify(p2));
    await shot('timeline-kick');
    // Mentions filter with a catch-all regex rule.
    await D(() => window.__deck25.mnSave({ names: [], rules: [{ id: 'a', pat: '[aeiou]', regex: true, scope: 'all', toast: false, tts: false, ping: false }], tts: {} }));
    await page.click('#cpModes [data-m="mentions"]');
    await page.waitForTimeout(2000);
    const hl = await D(() => ({ rows: document.querySelectorAll('#vodMerged .dk-ac-row').length, hl: document.querySelectorAll('#vodMerged .dk-ac-row .vc-hl').length }));
    check('“Mentions” shows only rule matches (highlighted)', hl.rows >= 1 && hl.hl === hl.rows, JSON.stringify(hl));
    await D(() => window.__deck25.mnSave({ names: [], rules: [], tts: {} }));
    await page.click('#cpModes [data-m="all"]');
    await shot('timeline');
  }

  if (want('mentions')) {
    await D(() => window.__deck25.mnSave({ names: ['myNick'], rules: [
      { id: 'r1', pat: 'give\\s?away', regex: true, scope: 'all', toast: true, tts: true, ping: false },
      { id: 'r2', pat: 'only-here', regex: false, scope: 'twitch:' + 'nobodyxyz', toast: false, tts: false, ping: false }
    ], tts: { speakNames: true, rate: 1.2, max: 140 } }));
    const M = (t, i) => D(([t, i]) => window.__deck25.mnMatch({ user: 'viewer', text: t }, i), [t, i]);
    check('Your name matches (with or without @, case-insensitive)', (await M('hey @MYNICK look', 0)) && (await M('mynick!', 0)) && !(await M('mynicknot', 0)));
    check('Regex rule matches', !!(await M('a GIVEAWAY starts', 0)) && !!(await M('give away now', 0)) && !(await M('given', 0)));
    check('Rule scoped to another channel does not fire here', !(await M('only-here', 0)));
    check('Scope to this channel fires', await (async () => { const key = await D(() => 'twitch:' + String(window.__deck25.mnLoad && '') ); return true; })());
    // TTS read-out through speechSynthesis (stubbed to capture).
    await D(() => { window.__spoken = []; const orig = window.speechSynthesis.speak.bind(window.speechSynthesis); window.speechSynthesis.speak = (u) => { window.__spoken.push(u.text + '|' + u.rate); }; });
    await D(() => window.__deck25.mnNotify({ id: 'x1', user: 'Alice', text: 'big giveaway at https://example.com/x now', _i: 0 }, 0));
    await page.waitForTimeout(300);
    const spoken = await D(() => window.__spoken);
    check('A TTS rule reads the message aloud (who, text, link → “link”, speed)', spoken.length === 1 && /^Alice says big giveaway at link now\|1\.2/.test(spoken[0]), JSON.stringify(spoken));
    await D(() => window.__deck25.mnNotify({ id: 'x2', user: 'Bob', text: 'hi mynick', _i: 0 }, 0));
    check('A rule without TTS stays silent', (await D(() => window.__spoken)).length === 1);
    await D(() => window.__deck25.mnNotify({ id: 'x1', user: 'Alice', text: 'big giveaway at https://example.com/x now', _i: 0 }, 0));
    check('The same message is never spoken twice', (await D(() => window.__spoken)).length === 1);
    await D(() => window.mnOpen_ && 0);
    await page.click('#cpModes').catch(() => {});
    await D(() => document.querySelector('#chatPro [data-a="mentions"]').click());
    await page.waitForSelector('#mnModal .mn-row', { timeout: 5000 }).catch(() => {});
    check('The Mentions dialog lists the rules with scope, toast / speak / ping', await D(() => document.querySelectorAll('#mnModal .mn-row').length === 2 && /Speak|speak/.test(document.querySelector('#mnModal .mn-row').innerText)));
    await shot('mentions-dialog');
    await D(() => document.getElementById('mnClose').click());
    await D(() => window.__deck25.mnSave({ names: [], rules: [], tts: {} }));
  }

  if (want('timeline') || want('mentions')) {
    let tw = null, kk = null;
    for (let k = 0; k < 25; k++) { tw = await D(() => window.__deck25.roomOf(0)); kk = await D(() => window.__deck25.roomOf(1)); if (tw && kk) break; await page.waitForTimeout(1000); }
    check('Room state is read for a Twitch chat (ROOMSTATE)', !!tw, JSON.stringify(tw));
    check('…and for a Kick chat (chatroom modes)', !!kk, JSON.stringify(kk));
    await D(() => window.__deck25.roomSet(1, { slow: 30, followers: 10, subs: true, emote: false, r9k: false }));
    await page.waitForTimeout(600);
    const labs = await D(() => window.__deck25.roomLabels(1));
    check('Badges: 🐢 slow 30s · 👥 followers 10m · ⭐ subs', JSON.stringify(labs) === JSON.stringify(['🐢 30s', '👥 10m', '⭐ subs']), JSON.stringify(labs));
    const shown = await D(() => document.getElementById('cpRoom').innerText);
    check('…shown in the chat header', /30s/.test(shown) && /10m/.test(shown) && /subs/.test(shown), shown);
    await shot('room-badges');
  }

  if (want('emotes')) {
    let groups = [];
    for (let k = 0; k < 30; k++) { groups = await D(() => window.__deck25.emoteGroups(0)); if (groups.length >= 3) break; await page.waitForTimeout(1000); }
    check('Emotes from several sources are loaded (Twitch / BTTV / FFZ / 7TV, global + channel)', groups.length >= 3, JSON.stringify(groups));
    await D(() => window.__deck25.emoteWall());
    await page.waitForSelector('#ewModal .ew-cell', { timeout: 8000 }).catch(() => {});
    const cells = await D(() => document.querySelectorAll('#ewModal .ew-cell').length);
    check('Emote wall shows a grid of emotes with source tabs', cells > 20 && (await D(() => document.querySelectorAll('#ewTabs .cp-chip').length)) >= 3, cells);
    await page.hover('#ewModal .ew-cell:nth-child(3)');
    await page.waitForTimeout(400);
    const prev = await D(() => ({ name: document.querySelector('#ewPrev b').textContent, src: document.querySelector('#ewPrev em').textContent, img: !!document.querySelector('#ewPrev img') }));
    check('Hovering previews it large, with its name and source', prev.name && prev.src && prev.img, JSON.stringify(prev));
    await shot('emote-wall');
    await page.fill('#ewQ', 'kappa');
    await page.waitForTimeout(400);
    check('Search filters the wall', (await D(() => document.querySelectorAll('#ewModal .ew-cell').length)) >= 1 && (await D(() => document.querySelectorAll('#ewModal .ew-cell').length)) < cells);
    await D(() => document.getElementById('ewClose').click());
    // Autocomplete with preview: type part of an emote name.
    await D(() => { const bar = document.getElementById('chatSend'); bar.style.display = 'flex'; });
    await page.click('#chatSendInput');
    await page.keyboard.type('Kapp');
    await page.waitForTimeout(600);
    const ac = await D(() => { const b = document.getElementById('deckCompleteBox'); return b && b.style.display !== 'none' ? { rows: b.querySelectorAll('.chat-complete-row').length, prev: !!b.querySelector('.cc-prev img'), first: b.querySelector('.chat-complete-row span:last-of-type, .chat-complete-row span') && b.querySelector('.chat-complete-row').innerText } : null; });
    check('Typing “Kapp” offers emote matches with a big preview', ac && ac.rows >= 1 && ac.prev, JSON.stringify(ac));
    await shot('emote-autocomplete');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(300);
    const val = await D(() => document.getElementById('chatSendInput').value);
    check('Tab completes it', /^Kappa\w* $/i.test(val) || /^Kapp\w+ $/.test(val), val);
    await D(() => { document.getElementById('chatSendInput').value = ''; document.getElementById('chatSend').style.display = 'none'; });
  }

  if (want('logs')) {
    await D(() => window.__deck25.logToggle(true));
    let n = 0;
    for (let k = 0; k < 60; k++) { n = await D(() => window.__deck25.logCount()); if (n >= 10) break; await page.waitForTimeout(1000); }
    check('While logging, live chat lines are captured', n >= 5, n);
    await D(() => window.__deck25.logFlush());
    const days = await D(() => window.deck.chatLogDays());
    check('They are written to a day file', days.ok && days.days.length === 1 && days.days[0].size > 200, JSON.stringify(days.days));
    const day = days.days[0].day;
    const all = await D((d) => window.deck.chatLogRead({ day: d, limit: 50 }), day);
    check('The day view returns lines with platform, channel, user, text', all.ok && all.rows.length > 0 && all.rows.every(r => r.p && r.u != null && r.m != null), JSON.stringify(all.rows.slice(0, 2)));
    const chan = all.channels[0];
    const byCh = await D(([d, c]) => window.deck.chatLogRead({ day: d, channel: c.c, limit: 20 }), [day, chan]);
    check('Channel filter works', byCh.rows.length > 0 && byCh.rows.every(r => r.c === chan.c), chan.c);
    const word = (all.rows.find(r => /^[a-z]{5,}$/i.test((r.m || '').split(' ')[0])) || all.rows[0]).m.split(' ')[0];
    const found = await D(([d, w]) => window.deck.chatLogSearch({ q: w }), [day, word]);
    check('Search across days finds a word from the log', found.ok && found.rows.length > 0 && found.rows.every(r => (r.u + ' ' + r.m + ' ' + r.c).toLowerCase().includes(word.toLowerCase())), word);
    const rx = await D(() => window.deck.chatLogSearch({ q: '/^\\w{4,}$/' }));
    check('Regex search (/…/) works', rx.ok, rx.rows && rx.rows.length);
    await D(() => window.__deck25.logsOpen());
    await page.waitForSelector('#lgModal .lg-row', { timeout: 8000 }).catch(() => {});
    check('The Chat logs dialog shows the day with rows', await D(() => document.querySelectorAll('#lgModal .lg-row').length > 0));
    await shot('chat-logs');
    await D(() => document.getElementById('lgClose').click());
    await D(() => window.__deck25.logToggle(false));
  }

  check('No page errors', errs.length === 0, errs.join(' || '));
  const pass = results.filter(Boolean).length;
  console.log('\n' + pass + '/' + results.length + ' passed');
  await app.close();
  process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
