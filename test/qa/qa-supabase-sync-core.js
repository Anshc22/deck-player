'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const sb = require('../../main-modules/supabase-sync');

function makeMockSupabase() {
  const metaByUser = new Map();
  const itemsByUser = new Map(); // userId -> Map(bucket -> row)
  let paused = false;
  let ciphertextGets = 0;
  let metaListGets = 0;

  const fetchFn = async (urlStr, opts = {}) => {
    if (paused) {
      return {
        ok: false,
        status: 540,
        text: async () => JSON.stringify({ message: 'Project is paused due to inactivity' })
      };
    }
    const u = new URL(urlStr);
    const method = (opts.method || 'GET').toUpperCase();
    const body = opts.body ? JSON.parse(opts.body) : null;
    const auth = String((opts.headers && opts.headers.Authorization) || '');
    const userId = auth.startsWith('Bearer tok-') ? auth.slice('Bearer tok-'.length) : null;

    const jsonRes = (status, data) => ({
      ok: status >= 200 && status < 300,
      status,
      text: async () => (data == null ? '' : JSON.stringify(data))
    });

    if (u.pathname === '/auth/v1/settings') return jsonRes(200, { external: { email: true, google: true } });
    if (u.pathname === '/auth/v1/otp' && method === 'POST') return jsonRes(200, {});
    if (u.pathname === '/auth/v1/verify' && method === 'POST') {
      if (body.token !== '123456') return jsonRes(400, { error_description: 'Invalid OTP' });
      return jsonRes(200, {
        access_token: 'tok-user-1',
        refresh_token: 'ref-user-1',
        expires_in: 3600,
        user: { id: 'user-1', email: body.email }
      });
    }
    if (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'password') {
      return jsonRes(200, {
        access_token: 'tok-user-1',
        refresh_token: 'ref-user-1',
        expires_in: 3600,
        user: { id: 'user-1', email: body.email }
      });
    }
    if (u.pathname === '/auth/v1/logout') return jsonRes(204, null);

    if (!userId) return jsonRes(401, { message: 'Unauthorized' });

    if (u.pathname === '/rest/v1/deck_sync_meta') {
      if (method === 'GET') {
        const row = metaByUser.get(userId);
        return jsonRes(200, row ? [row] : []);
      }
      if (method === 'POST') {
        metaByUser.set(userId, Object.assign({}, body));
        return jsonRes(201, null);
      }
      if (method === 'DELETE') {
        metaByUser.delete(userId);
        return jsonRes(204, null);
      }
    }

    if (u.pathname === '/rest/v1/deck_sync_items') {
      if (!itemsByUser.has(userId)) itemsByUser.set(userId, new Map());
      const map = itemsByUser.get(userId);
      if (method === 'GET') {
        const bEq = u.searchParams.get('bucket');
        if (bEq && bEq.startsWith('eq.')) {
          ciphertextGets++;
          const row = map.get(bEq.slice(3));
          return jsonRes(200, row ? [row] : []);
        }
        metaListGets++;
        const rows = Array.from(map.values()).map(r => ({
          bucket: r.bucket,
          revision: r.revision,
          content_hash: r.content_hash,
          byte_size: r.byte_size,
          updated_at: r.updated_at,
          updated_by: r.updated_by
        }));
        return jsonRes(200, rows);
      }
      if (method === 'POST') {
        map.set(body.bucket, Object.assign({}, body));
        return jsonRes(201, null);
      }
      if (method === 'DELETE') {
        map.clear();
        return jsonRes(204, null);
      }
    }

    return jsonRes(404, { message: 'Not found: ' + u.pathname });
  };

  return {
    fetchFn,
    setPaused: (v) => { paused = !!v; },
    getCounts: () => ({ ciphertextGets, metaListGets }),
    resetCounts: () => { ciphertextGets = 0; metaListGets = 0; },
    getRawItem: (userId, bucket) => itemsByUser.get(userId)?.get(bucket) || null
  };
}

function makeDevice(mock, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sync-test-'));
  let settings = Object.assign({ uiScale: 0.9, mediaSaveDir: 'C:\\Local\\Only', restApiToken: 'local-only-tok' }, opts.settings || {});
  let oauth = Object.assign({}, opts.oauth || {});
  let scrobble = Object.assign({ trakt: { accessToken: '' }, mal: { accessToken: '' } }, opts.scrobble || {});
  let ytCookies = opts.ytCookies || { signedIn: false, cookies: [] };
  let twitchCookies = opts.twitchCookies || { signedIn: false, cookies: [] };
  let kickCookies = opts.kickCookies || { signedIn: false, cookies: [] };
  let now = opts.now || 1765600000000;

  const client = sb.create({
    userDataDir: dir,
    fetchFn: mock.fetchFn,
    nowFn: () => now,
    safeStorage: {
      canUse: () => true,
      encrypt: (s) => 'enc:v1:' + Buffer.from(s, 'utf8').toString('base64'),
      decrypt: (s) => ({ value: Buffer.from(s.slice(7), 'base64').toString('utf8'), pending: false })
    },
    getSettings: () => Object.assign({}, settings),
    saveSettingsPatch: (patch) => { settings = Object.assign({}, settings, patch); },
    getOAuthTokens: () => oauth,
    saveOAuthTokens: (next) => { oauth = Object.assign({}, oauth, next); },
    getYtCookies: async () => ytCookies,
    setYtCookies: async (next) => { if (next && next.signedIn) ytCookies = next; return true; },
    getTwitchCookies: async () => twitchCookies,
    setTwitchCookies: async (next) => { if (next && next.signedIn) twitchCookies = next; return true; },
    getKickCookies: async () => kickCookies,
    setKickCookies: async (next) => { if (next && next.signedIn) kickCookies = next; return true; },
    getScrobbleConfig: () => scrobble,
    saveScrobbleTokens: (sc) => {
      if (sc.traktAccessToken) scrobble.trakt.accessToken = sc.traktAccessToken;
      if (sc.malAccessToken) scrobble.mal.accessToken = sc.malAccessToken;
    }
  });

  return {
    dir,
    client,
    getSettings: () => settings,
    getOAuth: () => oauth,
    setOAuth: (next) => { oauth = next; },
    getYtCookies: () => ytCookies,
    getTwitchCookies: () => twitchCookies,
    getKickCookies: () => kickCookies,
    getScrobble: () => scrobble,
    advanceTime: (ms) => { now += ms; },
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true })
  };
}

test('AES-256-GCM + gzip E2EE roundtrip rejects wrong key and tampering', async () => {
  const salt = crypto.randomBytes(16).toString('base64');
  const k1 = await sb.deriveKeyAsync('correct-horse-battery', salt, { n: 16384, r: 8, p: 1 });
  const k2 = await sb.deriveKeyAsync('wrong-passphrase-1234', salt, { n: 16384, r: 8, p: 1 });
  const { ciphertext } = sb.encryptPayload({ secret: 'sk-ai-12345', list: [1, 2, 3] }, k1);
  assert.ok(ciphertext.startsWith('e2e:v1:'));
  assert.ok(!ciphertext.includes('sk-ai-12345'), 'plaintext must never appear in ciphertext');
  assert.deepEqual(sb.decryptPayload(ciphertext, k1), { secret: 'sk-ai-12345', list: [1, 2, 3] });
  assert.throws(() => sb.decryptPayload(ciphertext, k2));
});

test('two-device E2EE sync transfers buckets, secrets, and extra main files while excluding per-device items', async () => {
  const mock = makeMockSupabase();
  const devA = makeDevice(mock, {
    settings: {
      uiScale: 0.9,
      mediaSaveDir: 'C:\\Surface\\Recordings',
      restApiToken: 'surface-rest-secret',
      youtubeApiKey: 'yt-key-A',
      aiKey: 'sk-or-A',
      aiVaultJson: '{"openrouter":"sk-or-A"}'
    },
    scrobble: { trakt: { accessToken: 'trakt-tok-A' }, mal: { accessToken: 'mal-tok-A' } },
    oauth: { youtube: { access_token: 'yt-access-A', refresh_token: 'yt-ref-A', expires_at: 1765609999000, updatedAt: 1765600001000 } }
  });
  const devB = makeDevice(mock, {
    settings: { uiScale: 1.1, mediaSaveDir: 'D:\\Laptop3050\\Clips', restApiToken: 'laptop-rest-secret' }
  });

  try {
    // Seed extra main files + torrent-settings (opt-in secret) on Device A
    fs.writeFileSync(path.join(devA.dir, 'deck-torrent-library.json'), JSON.stringify({ items: [{ title: 'Show A' }] }));
    fs.writeFileSync(path.join(devA.dir, 'media-relinks.json'), JSON.stringify({ fp1: 'C:\\Videos\\ep1.mkv' }));
    fs.writeFileSync(path.join(devA.dir, 'deck-torrent-settings.json'), JSON.stringify({ qbitPass: 'local-only-qbit' }));

    // Device A signs in via email OTP and creates encrypted vault
    devA.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key-demo' });
    assert.equal((await devA.client.sendOtp('ansh@example.com')).ok, true);
    assert.equal((await devA.client.verifyOtp('ansh@example.com', '123456')).ok, true);
    const uA = await devA.client.unlockPassphrase('super-secret-passphrase');
    assert.equal(uA.ok, true);
    assert.equal(uA.created, true);

    const pushA = await devA.client.syncNow({
      rendererBuckets: {
        settings: { theme: 'abyss', speedLocal: 2 },
        library: { deck_yt_queue_v1: '[{"url":"https://youtu.be/abc"}]' }
      },
      subsSecrets: { pass: 'sub-pass-A', key: 'sub-key-A' }
    });
    assert.equal(pushA.ok, true);
    assert.ok(pushA.pushed.includes('library'));
    assert.ok(pushA.pushed.includes('extra_main'));
    assert.ok(pushA.pushed.includes('secrets_static'));
    assert.ok(pushA.pushed.includes('secrets_oauth'));

    // Verify Supabase only holds encrypted ciphertext (zero plaintext leakage)
    const rawSec = mock.getRawItem('user-1', 'secrets_static');
    assert.ok(rawSec && rawSec.ciphertext.startsWith('e2e:v1:'));
    assert.ok(!rawSec.ciphertext.includes('sk-or-A'));
    assert.ok(!rawSec.ciphertext.includes('surface-rest-secret'));

    // Device B signs in, rejects wrong passphrase, unlocks with right passphrase, and pulls
    devB.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key-demo' });
    assert.equal((await devB.client.signInPassword('ansh@example.com', 'password123', false)).ok, true);
    const bad = await devB.client.unlockPassphrase('wrong-passphrase-999');
    assert.equal(bad.ok, false);
    assert.equal(bad.wrongPassphrase, true);

    const good = await devB.client.unlockPassphrase('super-secret-passphrase');
    assert.equal(good.ok, true);
    assert.equal(good.created, false);

    const pullB = await devB.client.syncNow({ rendererBuckets: {} });
    assert.equal(pullB.ok, true);
    assert.equal(pullB.pulled.library.deck_yt_queue_v1, '[{"url":"https://youtu.be/abc"}]');
    assert.equal(pullB.subsSecrets.pass, 'sub-pass-A');
    assert.equal(pullB.subsSecrets.key, 'sub-key-A');

    // Static secrets & scrobble & OAuth arrived on Device B
    assert.equal(devB.getSettings().aiKey, 'sk-or-A');
    assert.equal(devB.getSettings().youtubeApiKey, 'yt-key-A');
    assert.equal(devB.getScrobble().trakt.accessToken, 'trakt-tok-A');
    assert.equal(devB.getOAuth().youtube.access_token, 'yt-access-A');

    // Per-device values & opt-in torrent logins were NEVER overwritten
    assert.equal(devB.getSettings().uiScale, 1.1);
    assert.equal(devB.getSettings().mediaSaveDir, 'D:\\Laptop3050\\Clips');
    assert.equal(devB.getSettings().restApiToken, 'laptop-rest-secret');
    assert.equal(fs.existsSync(path.join(devB.dir, 'deck-torrent-settings.json')), false);

    // Extra main-process files (Torrents library + media-relinks) synced!
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(devB.dir, 'deck-torrent-library.json'), 'utf8')), { items: [{ title: 'Show A' }] });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(devB.dir, 'media-relinks.json'), 'utf8')), { fp1: 'C:\\Videos\\ep1.mkv' });

    // Pre-pull safety backup exists on Device B
    assert.equal(fs.existsSync(path.join(devB.dir, 'backups', 'deck-sync-prepull-backup.json')), true);

    // Delta bandwidth check: unchanged second sync downloads ZERO ciphertext rows
    mock.resetCounts();
    const noopA = await devA.client.syncNow({
      rendererBuckets: {
        settings: { theme: 'abyss', speedLocal: 2 },
        library: { deck_yt_queue_v1: '[{"url":"https://youtu.be/abc"}]' }
      },
      subsSecrets: { pass: 'sub-pass-A', key: 'sub-key-A' }
    });
    assert.equal(noopA.ok, true);
    assert.equal(noopA.pushed.length, 0);
    assert.equal(mock.getCounts().metaListGets, 1);
    assert.equal(mock.getCounts().ciphertextGets, 0, 'unchanged sync must not download ciphertext');
  } finally {
    devA.cleanup();
    devB.cleanup();
  }
});

test('OAuth refresh-rotation safeguard pulls fresh Spotify token before refreshing and preserves concurrent providers', async () => {
  const mock = makeMockSupabase();
  const devA = makeDevice(mock, {
    oauth: {
      spotify: { access_token: 'sp-v1', refresh_token: 'sp-ref-v1', expires_at: 1765600100000, updatedAt: 1765600000000 },
      twitch: { access_token: 'tw-v1', refresh_token: 'tw-ref-v1', expires_at: 1765600100000, updatedAt: 1765600000000 }
    }
  });
  const devB = makeDevice(mock, {
    oauth: {
      spotify: { access_token: 'sp-v1', refresh_token: 'sp-ref-v1', expires_at: 1765600100000, updatedAt: 1765600000000 },
      twitch: { access_token: 'tw-v1', refresh_token: 'tw-ref-v1', expires_at: 1765600100000, updatedAt: 1765600000000 }
    }
  });

  try {
    for (const d of [devA, devB]) {
      d.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
      await d.client.signInPassword('ansh@example.com', 'password123', false);
      await d.client.unlockPassphrase('shared-passphrase');
    }

    // Device A rotates Spotify and pushes immediately
    devA.advanceTime(5000);
    devA.setOAuth(Object.assign({}, devA.getOAuth(), {
      spotify: { access_token: 'sp-v2-fresh', refresh_token: 'sp-ref-v2', expires_at: 1765609999000, updatedAt: 1765600005000 }
    }));
    const nA = await devA.client.notifyOAuthUpdated('spotify');
    assert.equal(nA.ok, true);

    // Device B independently rotates Twitch, then calls beforeOAuthRefresh('spotify') before touching Spotify
    devB.advanceTime(6000);
    devB.setOAuth(Object.assign({}, devB.getOAuth(), {
      twitch: { access_token: 'tw-v2-fresh', refresh_token: 'tw-ref-v2', expires_at: 1765609999000, updatedAt: 1765600006000 }
    }));
    const pre = await devB.client.beforeOAuthRefresh('spotify');
    assert.equal(pre.updated, true);
    assert.equal(devB.getOAuth().spotify.access_token, 'sp-v2-fresh', 'Device B adopts Device A rotated Spotify token');
    assert.equal(devB.getOAuth().spotify.refresh_token, 'sp-ref-v2');
    assert.equal(devB.getOAuth().twitch.access_token, 'tw-v2-fresh', 'Device B newer Twitch token is preserved');
  } finally {
    devA.cleanup();
    devB.cleanup();
  }
});

test('Supabase 7-day inactivity pause (HTTP 540) reports paused state, queues dirty buckets, and recovers cleanly', async () => {
  const mock = makeMockSupabase();
  const dev = makeDevice(mock);
  try {
    dev.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
    await dev.client.signInPassword('ansh@example.com', 'password123', false);
    await dev.client.unlockPassphrase('shared-passphrase');

    mock.setPaused(true);
    const pausedRes = await dev.client.syncNow({
      rendererBuckets: { queue: { deck_play_queue_v1: '[{"url":"https://youtu.be/offline"}]' } }
    });
    assert.equal(pausedRes.ok, false);
    assert.equal(pausedRes.paused, true);
    assert.match(pausedRes.error, /paused/i);
    assert.ok(pausedRes.status.dirtyCount >= 1);

    mock.setPaused(false);
    const okRes = await dev.client.syncNow({
      rendererBuckets: { queue: { deck_play_queue_v1: '[{"url":"https://youtu.be/offline"}]' } }
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status.paused, false);
    assert.equal(okRes.status.dirtyCount, 0);
    assert.ok(okRes.pushed.includes('queue'));
  } finally {
    dev.cleanup();
  }
});

test('E2EE YouTube browser cookies sync from signed-in Surface to signed-out 3050 with zero plaintext on server', async () => {
  const mock = makeMockSupabase();
  const sampleCookies = [
    { name: 'SAPISID', value: 'secret-sapisid-token-999', domain: '.youtube.com', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', expirationDate: 1999999999 },
    { name: 'LOGIN_INFO', value: 'secret-login-info-888', domain: '.youtube.com', path: '/', secure: true, httpOnly: true, sameSite: 'no_restriction', expirationDate: 1999999999 }
  ];
  const surface = makeDevice(mock, { ytCookies: { signedIn: true, cookies: sampleCookies } });
  const laptop3050 = makeDevice(mock, { ytCookies: { signedIn: false, cookies: [] } });
  try {
    for (const d of [surface, laptop3050]) {
      d.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
      await d.client.signInPassword('ansh@example.com', 'password123', false);
      await d.client.unlockPassphrase('shared-passphrase');
    }

    const pushRes = await surface.client.syncNow({ rendererBuckets: {} });
    assert.equal(pushRes.ok, true);
    assert.ok(pushRes.pushed.includes('yt_cookies'), 'Surface must push yt_cookies bucket');

    // Verify ciphertext contains ZERO plaintext cookie values
    const rawRow = mock.getRawItem('user-1', 'yt_cookies');
    assert.ok(rawRow && rawRow.ciphertext, 'yt_cookies row must exist on server');
    assert.equal(rawRow.ciphertext.includes('secret-sapisid-token-999'), false, 'cookie value must be E2EE encrypted');

    const pullRes = await laptop3050.client.syncNow({ rendererBuckets: {} });
    assert.equal(pullRes.ok, true);
    assert.equal(laptop3050.getYtCookies().signedIn, true, '3050 must adopt signed-in YouTube cookies');
    assert.equal(laptop3050.getYtCookies().cookies.length, 2);
    assert.equal(laptop3050.getYtCookies().cookies[0].value, 'secret-sapisid-token-999');
  } finally {
    surface.cleanup();
    laptop3050.cleanup();
  }
});

test('E2EE Twitch and Kick browser cookies sync from signed-in Surface to signed-out 3050 with zero plaintext on server', async () => {
  const mock = makeMockSupabase();
  const sampleTwitch = [
    { name: 'auth-token', value: 'secret-twitch-auth-777', domain: '.twitch.tv', path: '/', secure: true, httpOnly: false, sameSite: 'no_restriction', expirationDate: 1999999999 },
    { name: 'login', value: 'ansh_tv', domain: '.twitch.tv', path: '/', secure: true, httpOnly: false, sameSite: 'lax', expirationDate: 1999999999 }
  ];
  const sampleKick = [
    { name: 'session_token', value: 'secret-kick-sess-666', domain: '.kick.com', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 1999999999 }
  ];
  const surface = makeDevice(mock, {
    twitchCookies: { signedIn: true, cookies: sampleTwitch },
    kickCookies: { signedIn: true, cookies: sampleKick }
  });
  const laptop3050 = makeDevice(mock, {
    twitchCookies: { signedIn: false, cookies: [] },
    kickCookies: { signedIn: false, cookies: [] }
  });
  try {
    for (const d of [surface, laptop3050]) {
      d.client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
      await d.client.signInPassword('ansh@example.com', 'password123', false);
      await d.client.unlockPassphrase('shared-passphrase');
    }

    const pushRes = await surface.client.syncNow({ rendererBuckets: {} });
    assert.equal(pushRes.ok, true);
    assert.ok(pushRes.pushed.includes('twitch_cookies'), 'Surface must push twitch_cookies bucket');
    assert.ok(pushRes.pushed.includes('kick_cookies'), 'Surface must push kick_cookies bucket');

    const rawTw = mock.getRawItem('user-1', 'twitch_cookies');
    const rawKk = mock.getRawItem('user-1', 'kick_cookies');
    assert.ok(rawTw && rawTw.ciphertext && !rawTw.ciphertext.includes('secret-twitch-auth-777'), 'twitch_cookies must be E2EE encrypted');
    assert.ok(rawKk && rawKk.ciphertext && !rawKk.ciphertext.includes('secret-kick-sess-666'), 'kick_cookies must be E2EE encrypted');

    const pullRes = await laptop3050.client.syncNow({ rendererBuckets: {} });
    assert.equal(pullRes.ok, true);
    assert.equal(laptop3050.getTwitchCookies().signedIn, true, '3050 must adopt signed-in Twitch cookies');
    assert.equal(laptop3050.getTwitchCookies().cookies[0].value, 'secret-twitch-auth-777');
    assert.equal(laptop3050.getKickCookies().signedIn, true, '3050 must adopt signed-in Kick cookies');
    assert.equal(laptop3050.getKickCookies().cookies[0].value, 'secret-kick-sess-666');
  } finally {
    surface.cleanup();
    laptop3050.cleanup();
  }
});

test('NUL-corrupted deck-sync-state.json recovers automatically from rolling .bak without losing setup', async () => {
  const mock = makeMockSupabase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sb-bak-'));
  const safeStore = {
    canUse: () => true,
    encrypt: (s) => 'enc:v1:' + Buffer.from(String(s), 'utf8').toString('base64'),
    decrypt: (s) => ({ value: Buffer.from(String(s).slice(7), 'base64').toString('utf8'), pending: false })
  };
  try {
    const client1 = sb.create({ userDataDir: dir, fetchFn: mock.fetchFn, safeStorage: safeStore, nowFn: () => 1700000000000 });
    client1.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
    await client1.signInPassword('ansh@example.com', 'password123', false);
    await client1.unlockPassphrase('shared-passphrase');

    const statePath = path.join(dir, 'deck-sync-state.json');
    const bakPath = statePath + '.bak';
    assert.equal(fs.existsSync(statePath), true, 'primary state file must exist');
    assert.equal(fs.existsSync(bakPath), true, 'rolling .bak state file must exist');

    // Simulate NTFS power-loss zero-fill corruption of the primary state file.
    fs.writeFileSync(statePath, Buffer.alloc(4652, 0));

    const client2 = sb.create({ userDataDir: dir, fetchFn: mock.fetchFn, safeStorage: safeStore, nowFn: () => 1700000005000 });
    const st = client2.publicStatus();
    assert.equal(st.configured, true, 'must recover configured state from .bak');
    assert.equal(st.signedIn, true, 'must recover signed-in session from .bak');
    assert.equal(st.unlocked, true, 'must recover unlocked vault key from .bak');
    assert.equal(st.enabled, true, 'must keep sync enabled');
    assert.equal(st.lastError, '', 'recovered state must not show a fatal reset error');

    // Primary file on disk must also be healed back to valid JSON, and corrupt copy preserved.
    const healed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(healed.url, 'https://demo.supabase.co');
    const corruptCopies = fs.readdirSync(dir).filter(f => f.startsWith('deck-sync-state.json.corrupt.'));
    assert.equal(corruptCopies.length, 1, 'corrupt copy should be preserved for diagnostics');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('NUL-corrupted deck-sync-state.json with no .bak resets cleanly with readable error text (no NUL gaps)', () => {
  const mock = makeMockSupabase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sb-corrupt-'));
  try {
    fs.writeFileSync(path.join(dir, 'deck-sync-state.json'), Buffer.alloc(4652, 0));
    const client = sb.create({ userDataDir: dir, fetchFn: mock.fetchFn });
    const st = client.publicStatus();
    assert.equal(st.configured, false);
    assert.match(st.lastError, /zeroed out after an unexpected shutdown/i);
    assert.equal(/[\u0000-\u001F]/.test(st.lastError), false, 'lastError must not contain raw control/NUL chars');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('DECK_DISABLE_REMOTE_CLOUD_SYNC=1 blocks remote Supabase URLs while allowing 127.0.0.1 mock servers', async () => {
  const prev = process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC;
  process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC = '1';
  const mock = makeMockSupabase();
  const dirRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sb-qa-remote-'));
  const dirLocal = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sb-qa-local-'));
  try {
    const remoteClient = sb.create({ userDataDir: dirRemote, fetchFn: mock.fetchFn, nowFn: () => 1700000000000 });
    remoteClient.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key', enabled: true });
    assert.equal(remoteClient.publicStatus().enabled, false, 'remote cloud sync must report disabled under QA guard');
    const remoteRes = await remoteClient.signInPassword('ansh@example.com', 'password123', false);
    assert.equal(remoteRes.ok, false);
    assert.match(String(remoteRes.error || ''), /DECK_DISABLE_REMOTE_CLOUD_SYNC=1/);

    const localClient = sb.create({ userDataDir: dirLocal, fetchFn: mock.fetchFn, nowFn: () => 1700000000000 });
    localClient.configure({ url: 'http://127.0.0.1:54321', anonKey: 'anon-key', enabled: true });
    assert.equal(localClient.publicStatus().enabled, true, 'localhost mock server must remain allowed under QA guard');
    const localRes = await localClient.signInPassword('ansh@example.com', 'password123', false);
    assert.equal(localRes.ok, true);
  } finally {
    if (prev === undefined) delete process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC;
    else process.env.DECK_DISABLE_REMOTE_CLOUD_SYNC = prev;
    fs.rmSync(dirRemote, { recursive: true, force: true });
    fs.rmSync(dirLocal, { recursive: true, force: true });
  }
});

test('Egress guard: high-churn buckets respect push cooldowns while library pushes immediately and force bypasses cooldown', async () => {
  const mock = makeMockSupabase();
  let nowMs = 1700000000000;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-sb-egress-'));
  let cookieVal = 'tok-1';
  try {
    const client = sb.create({
      userDataDir: dir,
      fetchFn: mock.fetchFn,
      nowFn: () => nowMs,
      getYtCookies: async () => ({ signedIn: true, cookies: [{ name: 'SAPISID', value: cookieVal, domain: '.youtube.com', path: '/' }] })
    });
    client.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-key' });
    await client.signInPassword('ansh@example.com', 'password123', false);
    await client.unlockPassphrase('shared-passphrase');

    // Initial push succeeds for all buckets
    const r1 = await client.syncNow({
      auto: true,
      rendererBuckets: { library: { a: 1 }, history: { h: 1 }, ai_meta: { m: 1 } }
    });
    assert.equal(r1.ok, true);
    assert.ok(r1.pushed.includes('library'));
    assert.ok(r1.pushed.includes('history'));
    assert.ok(r1.pushed.includes('ai_meta'));
    assert.ok(r1.pushed.includes('yt_cookies'));

    // 30s later: mutate all four buckets; library pushes immediately, history/ai_meta/yt_cookies stay throttled
    nowMs += 30 * 1000;
    cookieVal = 'tok-2';
    const r2 = await client.syncNow({
      auto: true,
      rendererBuckets: { library: { a: 2 }, history: { h: 2 }, ai_meta: { m: 2 } }
    });
    assert.equal(r2.ok, true);
    assert.ok(r2.pushed.includes('library'), 'library must push immediately without cooldown');
    assert.equal(r2.pushed.includes('history'), false, 'history must be throttled within 3-min cooldown');
    assert.equal(r2.pushed.includes('ai_meta'), false, 'ai_meta must be throttled within 10-min cooldown');
    assert.equal(r2.pushed.includes('yt_cookies'), false, 'yt_cookies must be throttled within 6-hour cooldown');

    // Manual force sync bypasses cooldown immediately
    const r3 = await client.syncNow({
      force: true,
      rendererBuckets: { library: { a: 2 }, history: { h: 2 }, ai_meta: { m: 2 } }
    });
    assert.equal(r3.ok, true);
    assert.ok(r3.pushed.includes('history'), 'force sync must bypass history cooldown');
    assert.ok(r3.pushed.includes('yt_cookies'), 'force sync must bypass yt_cookies cooldown');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
