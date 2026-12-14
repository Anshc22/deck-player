'use strict';
// Packaged chat gate: proves the renderer CSP allows WebSockets and the Twitch
// native reader connects on a real channel, renders live messages, and logs no
// CSP violations. Run through scripts/qa-chat-csp-release.js so its assertions
// become the results.json promotion reads.
require('./lib/silent-electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { launch } = require('./lib/audit-app');
const { checks: assertLog } = require('./lib/assert-checks');
const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/chat-csp');
const PROFILE = path.resolve(process.env.DECK_TEST_PROFILE || path.join(OUT, 'profile'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TWITCH_CLIENT_ID = 'kimne78kx3ncx6brgo4mv6wki5h1ko';
// Mirror qa-chat-platforms-ui.js: resolve a currently live channel via GQL
// (a hardcoded channel is often offline and falls back to a VOD reader).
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
  return 'space';
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const { app, page, errors } = await launch({ profile: PROFILE });
  const csp = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text().slice(0, 300)); });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };

  try {
    const runtime = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, arch: process.arch, exe: process.execPath }));
    await check('Packaged ARM64 runtime is the requested executable', async () => {
      assert.equal(runtime.packaged, true);
      assert.equal(runtime.arch, 'arm64');
      if (process.env.DECK_EXE) assert.equal(runtime.exe.toLowerCase(), path.resolve(process.env.DECK_EXE).toLowerCase());
    });

    const cspText = await page.evaluate(() => {
      const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      return meta ? meta.content : '';
    });
    await check('CSP declares connect-src with ws: and wss:', async () => {
      assert.match(cspText, /connect-src[^;]*\bwss:/);
      assert.match(cspText, /connect-src[^;]*\bws:/);
    });

    const twitchLogin = process.env.QA_TWITCH_CHANNEL || process.env.DECK_TWITCH_CHANNEL || await twitchLiveLogin();
    const URL = 'https://www.twitch.tv/' + twitchLogin;
    const raw = await page.evaluate((chan) => new Promise((resolve) => {
      const out = { events: [], welcomed: false };
      let ws, poll, timeout;
      const finish = (why) => {
        out.why = why; out.state = ws ? ws.readyState : -1;
        clearInterval(poll); clearTimeout(timeout);
        try { if (ws) ws.close(); } catch (e) {}
        resolve(out);
      };
      try { ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443'); } catch (e) { resolve({ error: String(e && e.message || e) }); return; }
      ws.onopen = () => {
        out.events.push('open');
        ws.send('PASS SCHMOOPIIE');
        ws.send('NICK justinfan' + Math.floor(10000 + Math.random() * 80000));
        ws.send('JOIN #' + chan);
      };
      ws.onmessage = (ev) => { if (/Welcome, GLHF|CAP \* ACK/.test(String(ev.data))) out.welcomed = true; };
      ws.onerror = () => out.events.push('error');
      ws.onclose = () => { out.events.push('close'); if (!out.welcomed) finish('closed'); };
      poll = setInterval(() => { if (out.welcomed) finish('welcome'); }, 100);
      timeout = setTimeout(() => finish('timeout'), 20000);
    }), twitchLogin.toLowerCase());
    await check('Raw Twitch IRC handshake completes in the packaged renderer', async () => {
      assert.equal(raw.error, undefined);
      assert.equal(raw.welcomed, true);
    });

    await page.evaluate((url) => {
      const input = document.getElementById('urlInput');
      input.value = url;
      document.getElementById('loadForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }, URL);
    await page.waitForFunction(() => !!document.querySelector('.kchat[data-slot="0"]'), null, { timeout: 90000 });
    await check('Twitch native chat pane is built for the loaded channel', async () => {
      assert.equal(await page.locator('.kchat[data-slot="0"]').count(), 1);
    });

    const state = await page.waitForFunction(() => {
      const api = window.__deck25;
      const all = api && api.liveChat ? api.liveChat() : null;
      const st = all && all[0];
      return st && st.status === 'live' && st.n > 0 ? st : false;
    }, null, { timeout: 60000 }).then((handle) => handle.jsonValue());
    await check('Reader reaches live with real messages', async () => {
      assert.equal(state.key, 'twitch:' + twitchLogin.toLowerCase());
      assert.equal(state.status, 'live');
      assert.ok(state.n > 0, 'message count ' + state.n);
    });

    await page.waitForFunction(() => {
      const pane = document.querySelector('.kchat[data-slot="0"]');
      return pane && pane.querySelectorAll('.kchat-list .vc-row').length > 0;
    }, null, { timeout: 20000 });
    await page.waitForTimeout(2000);
    const view = await page.evaluate(() => {
      const pane = document.querySelector('.kchat[data-slot="0"]');
      const api = window.__deck25;
      const st = (api && api.liveChat ? api.liveChat() : {})[0];
      return {
        status: ((pane && pane.querySelector('.kchat-st')) || {}).textContent || '',
        dot: ((pane && pane.querySelector('.kchat-dot')) || {}).className || '',
        rows: pane ? pane.querySelectorAll('.kchat-list .vc-row').length : 0,
        empty: !!(pane && pane.querySelector('.vod-chat-empty')),
        n: st ? st.n : 0,
        sample: pane ? (pane.querySelector('.kchat-list .vc-row') || {}).textContent || '' : ''
      };
    });
    await check('Pane shows live status, not connecting', async () => {
      assert.match(view.status, /^(live|connected)$/);
      assert.equal(/st-(connecting|reconnecting|error)/.test(view.dot), false);
    });
    await check('Messages render as rows with reader text', async () => {
      assert.ok(view.rows > 0, 'rows ' + view.rows);
      assert.equal(view.empty, false);
      assert.ok(view.sample.trim().length > 0);
    });
    await check('No CSP violations were logged', async () => assert.deepEqual(csp, []));
    await check('No renderer errors were thrown', async () => assert.deepEqual(errors, []));

    await page.locator('.kchat[data-slot="0"]').screenshot({ path: path.join(OUT, 'packaged-chat.png'), animations: 'disabled' }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({
      passed: checks.length,
      runtime,
      view,
      checks,
      assertLog,
      errors,
      csp
    }, null, 2));
  } catch (error) {
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    fs.writeFileSync(path.join(OUT, 'failure.json'), JSON.stringify({ error: error.stack, checks, errors, csp }, null, 2));
    throw error;
  } finally {
    await app.evaluate(({ app }) => app.isQuitting = true).catch(() => {});
    await app.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
