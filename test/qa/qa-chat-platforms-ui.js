'use strict';
// Daily live-chat watchdog across every platform Deck reads natively:
// Twitch (IRC), Kick (Centrifugo), YouTube (InnerTube live_chat) and
// destiny.gg (DGG websocket). Loads one live channel per platform in the real
// app, waits for the reader to reach live/connected with real messages, and
// saves screenshots + verification.json for the scheduled run's report.
//
// Source mode by default; set DECK_EXE to check a packaged runtime.
// Usage: node --require ./test/qa/lib/silent-electron.js test/qa/qa-chat-platforms-ui.js
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { checks: assertLog } = require('./lib/assert-checks');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chat-platforms');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const KICK_CANDIDATES = ['dariusirl', 'xqc', 'trainwreckstv', 'kaicenat', 'adinross', 'jynxzi', 'tarik', 'ludwig'];
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';

async function kickLiveSlugs() {
  try {
    const res = await fetch('https://web.kick.com/api/v1/livestreams?limit=5&sort=viewer_count_desc', {
      headers: { 'User-Agent': 'DeckPlayer/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    const j = await res.json();
    const list = (j && j.data && j.data.livestreams) || [];
    return list.map((x) => x && x.channel && x.channel.slug).filter(Boolean);
  } catch (_) {}
  return [];
}

async function twitchLiveLogin() {
  try {
    const res = await fetch('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query: 'query { streams(first: 5) { edges { node { broadcaster { login } viewersCount } } } }' }),
      signal: AbortSignal.timeout(15000)
    });
    const json = await res.json();
    const edges = (json && json.data && json.data.streams && json.data.streams.edges) || [];
    for (const edge of edges) {
      const login = edge && edge.node && edge.node.broadcaster && edge.node.broadcaster.login;
      if (login) return login;
    }
  } catch (_) {}
  return 'monstercat';
}

async function youtubeLiveUrl() {
  const fallback = 'https://www.youtube.com/watch?v=jfKfPfyJRdk';
  try {
    const res = await fetch('https://www.youtube.com/@LofiGirl/live', {
      redirect: 'follow',
      headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000)
    });
    const html = await res.text();
    const hit = html.match(/watch\?v=([A-Za-z0-9_-]{11})/) || html.match(/"videoId":"([A-Za-z0-9_-]{11})"/);
    if (hit) return 'https://www.youtube.com/watch?v=' + hit[1];
  } catch (_) {}
  return fallback;
}

async function loadSlot(page, url) {
  await page.evaluate((u) => {
    const input = document.getElementById('urlInput');
    input.value = u;
    document.getElementById('loadForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
  }, url);
}

async function waitChat(page, plat, needMessages, timeout) {
  return page.waitForFunction((args) => {
    const api = window.__deck25;
    const st = api && api.liveChat ? api.liveChat()[0] : null;
    if (!st || st.plat !== args.plat) return false;
    if (!/^(live|connected)$/.test(st.status)) return false;
    if (args.needMessages && !(st.n > 0)) return false;
    return st;
  }, { plat, needMessages }, { timeout }).then((handle) => handle.jsonValue());
}

// The reader can report live a tick before the pane repaints; wait for the
// user-visible row so screenshots and the daily report show real chat, not the
// empty placeholder.
async function waitPaneRows(page, timeout) {
  try {
    await page.waitForFunction(() => {
      const pane = document.querySelector('.kchat[data-slot="0"]');
      return !!(pane && pane.querySelectorAll('.kchat-list .vc-row').length > 0);
    }, null, { timeout });
    return true;
  } catch (_) { return false; }
}

async function ytReaderProbe(page, videoId) {  let last = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    last = await page.evaluate(async (id) => {
      try { return await window.deck.ytLiveChat({ videoId: id }); }
      catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    }, videoId);
    if (last && last.ok && ((last.msgs && last.msgs.length) || last.continuation)) return last;
    await page.waitForTimeout(3000);
  }
  return last;
}

async function currentChat(page) {
  return page.evaluate(() => {
    const api = window.__deck25;
    const st = api && api.liveChat ? api.liveChat()[0] : null;
    const pane = document.querySelector('.kchat[data-slot="0"]');
    return {
      state: st || null,
      status: ((pane && pane.querySelector('.kchat-st')) || {}).textContent || '',
      dot: ((pane && pane.querySelector('.kchat-dot')) || {}).className || '',
      rows: pane ? pane.querySelectorAll('.kchat-list .vc-row').length : 0,
      empty: !!(pane && pane.querySelector('.vod-chat-empty')),
      sample: pane ? ((pane.querySelector('.kchat-list .vc-row') || {}).textContent || '').slice(0, 160) : ''
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const stale of ['failure.png', 'failure.json']) fs.rmSync(path.join(OUT, stale), { force: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const csp = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text().slice(0, 300)); });
  const checks = [];
  const results = {};
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let passed = false;

  try {
    const runtime = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, arch: process.arch, exe: process.execPath }));
    await check('Runtime boots with the renderer ready', async () => {
      assert.equal(typeof runtime.packaged, 'boolean');
      assert.ok(runtime.exe);
    });

    const cspText = await page.evaluate(() => {
      const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      return meta ? meta.content : '';
    });
    await check('CSP declares connect-src with ws: and wss:', async () => {
      assert.match(cspText, /connect-src[^;]*\bwss:/);
      assert.match(cspText, /connect-src[^;]*\bws:/);
    });

    // Twitch: resolve a currently live channel (space is often offline and
    // falls back to a VOD, which has no live reader), then require messages.
    const twitchLogin = process.env.DECK_TWITCH_CHANNEL || await twitchLiveLogin();
    await loadSlot(page, 'https://www.twitch.tv/' + twitchLogin);
    const twitch = await waitChat(page, 'twitch', true, 90000);
    const twitchRows = await waitPaneRows(page, 20000);
    const twitchView = await currentChat(page);
    await check('Twitch IRC reaches live, renders a row, and reports it in the pane', async () => {
      assert.match(twitch.key, /^twitch:/);
      assert.ok(twitch.n > 0, 'message count ' + twitch.n);
      assert.ok(twitchRows, 'no visible chat row');
      assert.match(twitchView.status, /live|connected/i);
    });
    results.twitch = { channel: twitchLogin, key: twitch.key, n: twitch.n, view: twitchView };
    await page.locator('.kchat[data-slot="0"]').screenshot({ path: path.join(OUT, '01-twitch.png'), animations: 'disabled' }).catch(() => {});

    // Kick: try live candidates until one produces real messages (n > 0);
    // keep the first connected-quiet candidate only as a last resort so the
    // assertion below always matches an active channel when one is available.
    let kick = null, kickSlug = '', kickQuiet = null, kickQuietSlug = '';
    const liveKick = await kickLiveSlugs();
    const kickCandidates = Array.from(new Set([process.env.DECK_KICK_CHANNEL, ...liveKick, ...KICK_CANDIDATES].filter(Boolean))).slice(0, 4);
    for (const slug of kickCandidates) {
      await loadSlot(page, 'https://kick.com/' + slug);
      kickSlug = slug;
      try {
        kick = await waitChat(page, 'kick', true, 25000);
        break;
      } catch (_) {
        try {
          const st = await page.waitForFunction(() => {
            const api = window.__deck25;
            const s = api && api.liveChat ? api.liveChat()[0] : null;
            return s && s.plat === 'kick' ? s : false;
          }, null, { timeout: 10000 }).then((handle) => handle.jsonValue());
          if (!kickQuiet && /^(live|connected)$/.test(st.status)) { kickQuiet = st; kickQuietSlug = slug; }
        } catch (_) {}
      }
    }
    if (!kick && kickQuiet) { kick = kickQuiet; kickSlug = kickQuietSlug; }
    if (!kick) {
      const st = await currentChat(page).catch(() => null);
      kick = st && st.state;
    }
    const kickRows = kick && kick.n > 0 ? await waitPaneRows(page, 20000) : false;
    const kickView = await currentChat(page);
    await check('Kick Centrifugo reaches live, renders a row, and reports it in the pane', async () => {
      assert.ok(kick, 'no Kick chat state');
      assert.match(kick.key, /^kick:/);
      assert.match(kick.status, /^(live|connected)$/);
      assert.ok(kick.n > 0, 'message count ' + kick.n);
      assert.ok(kickRows, 'no visible chat row');
      assert.match(kickView.status, /live|connected/i);
    });
    results.kick = { slug: kickSlug, key: kick.key, n: kick.n, status: kick.status, view: kickView };
    await page.locator('.kchat[data-slot="0"]').screenshot({ path: path.join(OUT, '02-kick.png'), animations: 'disabled' }).catch(() => {});

    // Reconnect check: force a reload/reconnect on the active Kick chat reader
    // and verify it recovers cleanly back to connected/live.
    const reconnected = await page.evaluate(() => {
      const btn = document.querySelector('.kchat[data-slot="0"] .kchat-reload, #chatReloadBtn');
      if (btn) { btn.click(); return true; }
      return false;
    });
    if (reconnected) {
      const afterReconnect = await waitChat(page, 'kick', false, 25000);
      await check('Kick Centrifugo reconnects cleanly after reload', async () => {
        assert.match(afterReconnect.status, /^(live|connected)$/);
      });
      results.kickReconnect = { status: afterReconnect.status, n: afterReconnect.n };
    }

    // Kick VOD chat replay (cold meta recovery with warm HLS cache — Finding #1).
    const kickVodCheck = await page.evaluate(async (slug) => {
      try {
        const r = await window.deck.fetchJson('https://kick.com/api/v2/channels/' + encodeURIComponent(slug) + '/videos');
        const list = Array.isArray(r && r.data) ? r.data : ((r && r.data && r.data.data) || []);
        const v = list.find((x) => x && (x.uuid || x.id) && x.channel_id && x.start_time);
        if (!v) return { skipped: true, why: 'no VOD with start_time' };
        const vid = String(v.uuid || v.id);
        localStorage.removeItem('deck_kick_chat_meta_v1');
        return { vid, slug, channelId: v.channel_id };
      } catch (e) { return { skipped: true, why: String(e && e.message || e) }; }
    }, kickSlug);
    if (kickVodCheck && kickVodCheck.vid) {
      await loadSlot(page, 'https://kick.com/' + kickVodCheck.slug + '/videos/' + kickVodCheck.vid);
      const vodChatOk = await page.waitForFunction(() => {
        const rows = document.querySelectorAll('.vod-chat[data-slot="0"] .vc-row').length;
        const meta = (() => { try { return JSON.parse(localStorage.getItem('deck_kick_chat_meta_v1') || '{}'); } catch (_) { return {}; } })();
        return rows > 0 && Object.keys(meta).length > 0 ? { rows, metaKeys: Object.keys(meta).length } : false;
      }, null, { timeout: 45000 }).then((h) => h.jsonValue()).catch(() => null);
      await check('Kick VOD chat replay recovers metadata without /api/v1/video and loads messages', async () => {
        assert.ok(vodChatOk && vodChatOk.rows > 0, 'Kick VOD chat rows did not load');
      });
      results.kickVodChat = { vid: kickVodCheck.vid, ...(vodChatOk || {}) };
      await page.locator('.vod-chat[data-slot="0"]').screenshot({ path: path.join(OUT, '04-kick-vod-chat.png'), animations: 'disabled' }).catch(() => {});
    }

    // YouTube: the owner may refuse the embed in source mode and fall back to
    // the in-app watch page, so prove the native InnerTube reader directly via
    // the same IPC the merged chat uses, then keep the slot screenshot.
    const ytUrl = await youtubeLiveUrl();
    const ytId = (ytUrl.match(/[?&]v=([A-Za-z0-9_-]{11})/) || [])[1];
    await loadSlot(page, ytUrl);
    const yt = await ytReaderProbe(page, ytId);
    await check('YouTube InnerTube reader returns live messages/continuation', async () => {
      assert.ok(yt && yt.ok, 'reader error: ' + ((yt && yt.error) || 'none'));
      assert.ok((yt.msgs && yt.msgs.length > 0) || yt.continuation, 'no messages or continuation');
    });
    await page.waitForTimeout(1500);
    results.youtube = { url: ytUrl, id: ytId, msgs: (yt.msgs || []).length, continuation: !!yt.continuation, view: await currentChat(page) };
    await page.locator('.kchat[data-slot="0"]').screenshot({ path: path.join(OUT, '03-youtube-chat.png'), animations: 'disabled' })
      .catch(() => page.screenshot({ path: path.join(OUT, '03-youtube.png') }).catch(() => {}));

    // destiny.gg: probe the main-process socket directly (the page itself is a
    // website slot and can be blank behind Cloudflare; the chat transport is
    // the `dgg-tail` IPC the merged reader polls).
    let dgg = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      dgg = await page.evaluate(async () => {
        try { return await window.deck.dggTail({ since: 0 }); }
        catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
      });
      if (dgg && dgg.ok && dgg.msgs && dgg.msgs.length) break;
      await page.waitForTimeout(3000);
    }
    await check('DGG chat socket returns real messages', async () => {
      assert.ok(dgg && dgg.ok, 'socket error: ' + ((dgg && dgg.error) || 'none'));
      assert.ok(dgg.msgs && dgg.msgs.length > 0, 'message count ' + ((dgg.msgs || []).length));
    });
    results.dgg = { ok: !!(dgg && dgg.ok), alive: !!(dgg && dgg.alive), n: (dgg && dgg.msgs ? dgg.msgs.length : 0), error: (dgg && dgg.error) || '' };

    const relevantErrors = errors.filter((e) => !/Failed to execute 'getLayoutMap' on 'Keyboard': getLayoutMap\(\) must be called from a top-level browsing context/.test(e));
    await check('No CSP violations were logged', async () => assert.deepEqual(csp, []));
    await check('No renderer errors were thrown', async () => assert.deepEqual(relevantErrors, []));

    const summary = { passed: checks.length, runtime, results, checks, assertLog, errors: relevantErrors, csp };
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify(summary, null, 2));
    passed = true;
    console.log(JSON.stringify({ ok: true, checks: checks.length, results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { key: v.key, n: v.n, status: v.status || (v.state && v.state.status) }])) }));
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, results, errors, csp }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
    // Keep the profile on failure for diagnosis; a green run leaves only the
    // report and screenshots so the daily task does not park ~77 MB on disk.
    if (passed) { try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) {} }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
