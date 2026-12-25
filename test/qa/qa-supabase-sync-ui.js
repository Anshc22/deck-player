'use strict';
// End-to-end silent Electron UI test for Supabase Multi-Device Encrypted Cloud Sync.
// Spins up a real local mock Supabase REST/Auth server, runs Deck against a
// lightweight copy of the real profile, configures Supabase, signs in via OTP,
// unlocks E2EE vault, pushes buckets, verifies zero plaintext on server, pulls a
// simulated second-device edit, captures screenshots, and checks hard reload.
require('./lib/silent-electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { launch } = require('./lib/audit-app');
const sb = require('../../main-modules/supabase-sync');

const OUT = path.resolve(process.env.DECK_AUDIT_OUTPUT || 'test/output/supabase-sync-ui');
const PROFILE = path.join(OUT, 'profile');
const LIVE_PROFILE = path.join(process.env.APPDATA || '', 'Deck');

function copyRealProfileSubset(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  if (!fs.existsSync(src)) return;
  const keep = ['deck-settings.json', 'deck-theme-boot.json', 'deck-yt-handles.json', 'Preferences', 'Local State'];
  for (const name of keep) {
    const s = path.join(src, name);
    try { if (fs.existsSync(s)) fs.copyFileSync(s, path.join(dst, name)); } catch (_) {}
  }
  const lsSrc = path.join(src, 'Local Storage');
  if (fs.existsSync(lsSrc)) {
    fs.cpSync(lsSrc, path.join(dst, 'Local Storage'), { recursive: true, force: true, filter: p => path.basename(p) !== 'LOCK' });
  }
}

function startMockSupabaseServer() {
  const metaByUser = new Map();
  const itemsByUser = new Map();
  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try { body = rawBody ? JSON.parse(rawBody) : null; } catch (_) {}
      const send = (status, data) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(data == null ? '' : JSON.stringify(data));
      };
      const auth = String(req.headers.authorization || '');
      const userId = auth.startsWith('Bearer tok-') ? auth.slice('Bearer tok-'.length) : null;

      if (u.pathname === '/auth/v1/settings') return send(200, { external: { email: true, google: true } });
      if (u.pathname === '/auth/v1/otp' && req.method === 'POST') return send(200, {});
      if (u.pathname === '/auth/v1/verify' && req.method === 'POST') {
        if (!body || body.token !== '654321') return send(400, { error_description: 'Invalid OTP' });
        return send(200, {
          access_token: 'tok-ui-user',
          refresh_token: 'ref-ui-user',
          expires_in: 3600,
          user: { id: 'ui-user', email: body.email }
        });
      }
      if (u.pathname === '/auth/v1/logout') return send(204, null);
      if (!userId) return send(401, { message: 'Unauthorized' });

      if (u.pathname === '/rest/v1/deck_sync_meta') {
        if (req.method === 'GET') return send(200, metaByUser.has(userId) ? [metaByUser.get(userId)] : []);
        if (req.method === 'POST') { metaByUser.set(userId, Object.assign({}, body)); return send(201, null); }
        if (req.method === 'DELETE') { metaByUser.delete(userId); return send(204, null); }
      }
      if (u.pathname === '/rest/v1/deck_sync_items') {
        if (!itemsByUser.has(userId)) itemsByUser.set(userId, new Map());
        const map = itemsByUser.get(userId);
        if (req.method === 'GET') {
          const bEq = u.searchParams.get('bucket');
          if (bEq && bEq.startsWith('eq.')) {
            const row = map.get(bEq.slice(3));
            return send(200, row ? [row] : []);
          }
          const rows = Array.from(map.values()).map(r => ({
            bucket: r.bucket, revision: r.revision, content_hash: r.content_hash,
            byte_size: r.byte_size, updated_at: r.updated_at, updated_by: r.updated_by
          }));
          return send(200, rows);
        }
        if (req.method === 'POST') { map.set(body.bucket, Object.assign({}, body)); return send(201, null); }
        if (req.method === 'DELETE') { map.clear(); return send(204, null); }
      }
      return send(404, { message: 'Not found' });
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: 'http://127.0.0.1:' + server.address().port,
        metaByUser,
        itemsByUser,
        close: () => new Promise(r => server.close(r))
      });
    });
  });
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  copyRealProfileSubset(LIVE_PROFILE, PROFILE);
  const mock = await startMockSupabaseServer();
  const { app, page, errors } = await launch({ profile: PROFILE });
  const checks = [];
  const check = async (name, fn) => { await fn(); checks.push(name); console.log('PASS ' + name); };
  let failed = false;

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
    await page.evaluate(() => { if (window.DeckStartup?.all) window.DeckStartup.all(); });
    await page.waitForTimeout(500);

    // Open Settings -> Cloud sync
    await page.evaluate(() => document.getElementById('settingsBtn')?.click());
    await page.waitForSelector('#settingsModal.open', { timeout: 5000 });
    await page.evaluate(() => {
      const nav = Array.from(document.querySelectorAll('#settingsModal .set-nav-item, #settingsModal .set-nav-btn, #settingsModal button')).find(b => /Cloud\s*sync/i.test(b.textContent || ''));
      if (nav) nav.click();
    });
    await page.waitForTimeout(300);

    await check('Cloud sync UI renders inside Settings ▸ Cloud sync', async () => {
      const vis = await page.evaluate(() => {
        const card = document.getElementById('cloudSyncCard');
        if (card) card.scrollIntoView({ block: 'start' });
        const r = card?.getBoundingClientRect();
        return !!(r && r.width > 200 && r.height > 100);
      });
      assert.equal(vis, true);
      await page.screenshot({ path: path.join(OUT, '01-cloud-sync-setup.png') });
    });

    await check('Configure Supabase project URL + Anon Key and Test connection', async () => {
      await page.fill('#csUrl', mock.url);
      await page.fill('#csAnonKey', 'sb-anon-demo-key');
      await page.click('#csTestBtn');
      await page.waitForFunction(() => /reachable and awake/i.test(document.getElementById('csMessage')?.textContent || ''), null, { timeout: 10000 });
      const authVisible = await page.evaluate(() => !document.getElementById('csAuthBox').hidden);
      assert.equal(authVisible, true);
    });

    await check('Sign in with email 6-digit OTP and unlock E2EE vault', async () => {
      await page.fill('#csEmail', 'ansh@example.com');
      await page.click('#csSendOtpBtn');
      await page.waitForFunction(() => !document.getElementById('csOtpRow').hidden, null, { timeout: 10000 });
      await page.fill('#csOtpCode', '654321');
      await page.click('#csVerifyOtpBtn');
      await page.waitForFunction(() => !document.getElementById('csVaultBox').hidden, null, { timeout: 10000 });

      await page.fill('#csPassphrase', 'my-deck-sync-passphrase');
      await page.click('#csUnlockBtn');
      await page.waitForFunction(() => /Sync complete/i.test(document.getElementById('csMessage')?.textContent || ''), null, { timeout: 15000 });
      assert.equal(await page.evaluate(() => document.getElementById('csStatusPill')?.textContent), 'Connected');
      await page.waitForTimeout(350);

      // Verify server stored E2EE metadata & encrypted buckets with zero plaintext
      assert.equal(mock.metaByUser.has('ui-user'), true);
      const bucketMap = mock.itemsByUser.get('ui-user');
      assert.ok(bucketMap && bucketMap.size >= 5, 'expected multiple partitioned buckets pushed');
      for (const [, row] of bucketMap) {
        assert.ok(row.ciphertext.startsWith('e2e:v1:'), 'every bucket must be client-side E2EE');
      }
      await page.evaluate(() => document.getElementById('cloudSyncCard')?.scrollIntoView({ block: 'start' }));
      await page.screenshot({ path: path.join(OUT, '02-cloud-sync-connected.png') });
    });

    await check('Second device update merges into live Deck on Sync now', async () => {
      // Simulate another laptop pushing a new Watch Later entry to Supabase
      const meta = mock.metaByUser.get('ui-user');
      const keyBuf = await sb.deriveKeyAsync('my-deck-sync-passphrase', meta.kdf_salt, meta.kdf_params);
      const remotePlaylists = {
        deck_watchlater_v1: JSON.stringify([{ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', label: 'Synced From 3050 Laptop', addedAt: Date.now() + 5000 }])
      };
      const enc = sb.encryptPayload(remotePlaylists, keyBuf);
      const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(remotePlaylists)).digest('hex');
      mock.itemsByUser.get('ui-user').set('playlists', {
        user_id: 'ui-user',
        bucket: 'playlists',
        revision: 99,
        content_hash: hash,
        ciphertext: enc.ciphertext,
        byte_size: enc.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date().toISOString()
      });

      const syncRes = await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));
      const wlRaw = await page.evaluate(() => localStorage.getItem('deck_watchlater_v1') || '');
      assert.ok(wlRaw.includes('Synced From 3050 Laptop'), 'Watch Later entry from second laptop must arrive locally (syncRes=' + JSON.stringify(syncRes) + ', wlRaw=' + wlRaw.slice(0, 120) + ')');
    });

    await check('Local files in Library stay per-device on both push and pull while online items sync live', async () => {
      // Seed a local file + an online video in localStorage library and push
      await page.evaluate(() => {
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify({
          items: [
            { url: 'file:///C:/Videos/LocalOnly.mkv', label: 'LocalOnly.mkv', kind: 'local-video' },
            { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', label: 'Online Synced Video', kind: 'youtube' }
          ],
          index: 0
        }));
      });
      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: true }));
      const meta = mock.metaByUser.get('ui-user');
      const keyBuf = await sb.deriveKeyAsync('my-deck-sync-passphrase', meta.kdf_salt, meta.kdf_params);
      const libRow = mock.itemsByUser.get('ui-user').get('library');
      assert.ok(libRow, 'library bucket must be pushed');
      const pushedLib = sb.decryptPayload(libRow.ciphertext, keyBuf);
      const pushedItems = JSON.parse(pushedLib.deck_yt_queue_v1).items;
      assert.equal(pushedItems.some(x => /LocalOnly\.mkv/i.test(x.url || x.label || '')), false, 'local file must NOT be uploaded to Supabase');
      assert.equal(pushedItems.some(x => x.url === 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'), true, 'online video must be uploaded');

      // Now simulate another laptop pushing a different online video + a stray local file
      const remoteLib = {
        deck_yt_queue_v1: JSON.stringify({
          items: [
            { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', label: 'From 3050 Library', kind: 'youtube' },
            { url: 'file:///F:/OtherLaptop/Private.mp4', label: 'Private.mp4', kind: 'local-video' }
          ],
          index: 0
        })
      };
      const enc = sb.encryptPayload(remoteLib, keyBuf);
      const hash = require('node:crypto').createHash('sha256').update(JSON.stringify(remoteLib)).digest('hex');
      mock.itemsByUser.get('ui-user').set('library', {
        user_id: 'ui-user',
        bucket: 'library',
        revision: (libRow.revision || 1) + 5,
        content_hash: hash,
        ciphertext: enc.ciphertext,
        byte_size: enc.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date().toISOString()
      });

      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));
      const after = await page.evaluate(() => ({
        stored: JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items,
        domText: document.getElementById('queueList')?.textContent || ''
      }));
      assert.equal(after.stored.some(x => x.url === 'file:///C:/Videos/LocalOnly.mkv'), true, 'this device local file must be preserved after pull');
      assert.equal(after.stored.some(x => x.url === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true, 'remote online video must arrive');
      assert.equal(after.stored.some(x => /Private\.mp4/i.test(x.url || x.label || '')), false, 'other device local file must be stripped on pull');
      assert.ok(after.domText.includes('From 3050 Library') || after.domText.includes('LocalOnly.mkv'), 'Library DOM must immediately re-render without restart');
    });

    await check('Library item removals sync across devices without resurrection on conflict, and watched % syncs live', async () => {
      const crypto = require('node:crypto');
      const sb = require('../../main-modules/supabase-sync');
      const meta = mock.metaByUser.get('ui-user');
      const keyBuf = await sb.deriveKeyAsync('my-deck-sync-passphrase', meta.kdf_salt, meta.kdf_params);

      // Seed both devices with videoA + videoB, and videoA watched at 10% locally
      const now = Date.now();
      await page.evaluate((ts) => {
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify({
          items: [
            { url: 'https://www.youtube.com/watch?v=vidKeep1111', label: 'Keep Video', kind: 'youtube', addedAt: ts - 60000 },
            { url: 'https://www.youtube.com/watch?v=vidDrop2222', label: 'Remove Me', kind: 'youtube', addedAt: ts - 60000 }
          ],
          index: 0
        }));
        localStorage.setItem('deck_watched_v1', JSON.stringify({
          'yt:vidKeep1111': { max: 100, dur: 1000, first: ts - 60000, last: ts - 30000 }
        }));
        localStorage.setItem('deck_resume_v1', JSON.stringify({
          'yt:vidKeep1111': { t: 100, dur: 1000, at: ts - 30000 }
        }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'deck_yt_queue_v1' }));
      }, now);
      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));

      // Concurrently: local device edits library at (now - 5000) + has a local disk file,
      // while remote device has a NEWER library state at (now) AND watched vidKeep1111 to 65%.
      await page.evaluate((ts) => {
        const cur = JSON.parse(localStorage.getItem('deck_yt_queue_v1'));
        cur.items.push({ url: 'https://www.youtube.com/watch?v=vidLocal333', label: 'Older Local Edit', kind: 'youtube', addedAt: ts - 5000 });
        cur.items.push({ url: 'file:///C:/Videos/local-only.mp4', label: 'Local Disk File', kind: 'local' });
        cur.updatedAt = ts - 5000;
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify(cur));
        window.dispatchEvent(new StorageEvent('storage', { key: 'deck_yt_queue_v1' }));
      }, now);
      const libRow = mock.itemsByUser.get('ui-user').get('library');
      const remoteLibDel = {
        deck_yt_queue_v1: JSON.stringify({
          items: [
            { url: 'https://www.youtube.com/watch?v=vidKeep1111', label: 'Keep Video', kind: 'youtube', addedAt: now - 60000 },
            { url: 'https://www.youtube.com/watch?v=vidRemote444', label: 'Newest Remote Item', kind: 'youtube', addedAt: now }
          ],
          index: 0,
          updatedAt: now
        })
      };
      const encLib = sb.encryptPayload(remoteLibDel, keyBuf);
      mock.itemsByUser.get('ui-user').set('library', {
        user_id: 'ui-user',
        bucket: 'library',
        revision: (libRow.revision || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(remoteLibDel)).digest('hex'),
        ciphertext: encLib.ciphertext,
        byte_size: encLib.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date(now).toISOString()
      });

      const histRow = mock.itemsByUser.get('ui-user').get('history');
      const remoteHist = {
        deck_watched_v1: JSON.stringify({
          'yt:vidKeep1111': { max: 650, dur: 1000, first: now - 60000, last: now - 2000 }
        })
      };
      const encHist = sb.encryptPayload(remoteHist, keyBuf);
      mock.itemsByUser.get('ui-user').set('history', {
        user_id: 'ui-user',
        bucket: 'history',
        revision: ((histRow && histRow.revision) || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(remoteHist)).digest('hex'),
        ciphertext: encHist.ciphertext,
        byte_size: encHist.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date().toISOString()
      });

      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));

      const res = await page.evaluate(() => {
        const items = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items;
        const watched = JSON.parse(localStorage.getItem('deck_watched_v1') || '{}')['yt:vidKeep1111'] || null;
        return {
          urls: items.map(x => x.url),
          watchedMax: watched ? watched.max : 0,
          watchedPct: watched && watched.dur ? Math.round((watched.max / watched.dur) * 100) : 0
        };
      });
      assert.deepEqual(
        res.urls.filter(u => !u.startsWith('file:')),
        ['https://www.youtube.com/watch?v=vidKeep1111', 'https://www.youtube.com/watch?v=vidRemote444'],
        'newer remote library state must become the exact online item list (no resurrection of older local items)'
      );
      assert.equal(res.urls.includes('file:///C:/Videos/local-only.mp4'), true, 'per-device local disk file must still be preserved');
      assert.equal(res.watchedPct, 65, 'remote watched % (65%) must merge over stale local 10%');

      // Reverse direction: local device updates library MORE RECENTLY (now + 10000) while remote has an older conflicting edit (now + 2000)
      const libRow2 = mock.itemsByUser.get('ui-user').get('library');
      const staleRemoteLib = {
        deck_yt_queue_v1: JSON.stringify({
          items: [{ url: 'https://www.youtube.com/watch?v=vidStale666', label: 'Stale Remote', kind: 'youtube', addedAt: now + 2000 }],
          index: 0,
          updatedAt: now + 2000
        })
      };
      const encStale = sb.encryptPayload(staleRemoteLib, keyBuf);
      mock.itemsByUser.get('ui-user').set('library', {
        user_id: 'ui-user',
        bucket: 'library',
        revision: (libRow2.revision || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(staleRemoteLib)).digest('hex'),
        ciphertext: encStale.ciphertext,
        byte_size: encStale.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date(now + 2000).toISOString()
      });
      await page.evaluate((ts) => {
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify({
          items: [
            { url: 'https://www.youtube.com/watch?v=vidRemote444', label: 'Newest Remote Item', kind: 'youtube', addedAt: ts },
            { url: 'https://www.youtube.com/watch?v=vidNewest555', label: 'Newest Local Item', kind: 'youtube', addedAt: ts + 10000 }
          ],
          index: 0,
          updatedAt: ts + 10000
        }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'deck_yt_queue_v1' }));
      }, now);
      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));
      const localAfterNewer = await page.evaluate(() => JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items.map(x => x.url));
      assert.deepEqual(
        localAfterNewer,
        ['https://www.youtube.com/watch?v=vidRemote444', 'https://www.youtube.com/watch?v=vidNewest555'],
        'newer local library state must win over older remote conflict'
      );
      const serverLibAfter = sb.decryptPayload(mock.itemsByUser.get('ui-user').get('library').ciphertext, keyBuf);
      const serverUrls = JSON.parse(serverLibAfter.deck_yt_queue_v1).items.map(x => x.url);
      assert.deepEqual(
        serverUrls,
        ['https://www.youtube.com/watch?v=vidRemote444', 'https://www.youtube.com/watch?v=vidNewest555'],
        'server library bucket must be pushed with the newer local state so all other devices converge'
      );

      // Regression guard: local-only actions (changing ytQueueIndex / adding a local disk file / title enrichment)
      // must NOT bump library updatedAt or change the cloud bucket hash, and an older remote Case A snapshot
      // must NEVER revert a newer local Library edit.
      const beforeNonEdit = await page.evaluate(() => {
        const beforeObj = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}');
        const beforeCollect = window.__deck25.cloudSync.collect().rendererBuckets.library.deck_yt_queue_v1;
        return { updatedAt: beforeObj.updatedAt, beforeCollect };
      });
      await page.evaluate(() => {
        // Trigger a local-only index change + local disk file save via real saveQueue() if accessible,
        // and verify stripped cloud payload ignores index and local files.
        const q = JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{}');
        q.index = 1;
        q.items.push({ url: 'file:///C:/Videos/another-local.mkv', label: 'Another Local', kind: 'local-video' });
        localStorage.setItem('deck_yt_queue_v1', JSON.stringify(q));
      });
      const afterNonEditCollect = await page.evaluate(() => window.__deck25.cloudSync.collect().rendererBuckets.library.deck_yt_queue_v1);
      assert.equal(
        afterNonEditCollect,
        beforeNonEdit.beforeCollect,
        'local-only index changes and local disk files must produce the exact same cloud library payload (zero spurious pushes)'
      );

      // Simulate an older remote library row (Case A / stale remote timestamp) arriving when local has a newer updatedAt:
      // local newer state must survive and push back to server instead of reverting!
      const libRow3 = mock.itemsByUser.get('ui-user').get('library');
      const olderPastSync = {
        deck_yt_queue_v1: JSON.stringify({
          items: [{ url: 'https://www.youtube.com/watch?v=vidPastRevert999', label: 'Past Sync Revert', kind: 'youtube', addedAt: now - 90000 }],
          index: 0,
          updatedAt: now - 90000
        })
      };
      const encOlder = sb.encryptPayload(olderPastSync, keyBuf);
      mock.itemsByUser.get('ui-user').set('library', {
        user_id: 'ui-user',
        bucket: 'library',
        revision: (libRow3.revision || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(olderPastSync)).digest('hex'),
        ciphertext: encOlder.ciphertext,
        byte_size: encOlder.byteSize,
        updated_by: 'stale-other-laptop',
        updated_at: new Date(now - 90000).toISOString()
      });
      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));
      const afterStalePull = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('deck_yt_queue_v1') || '{"items":[]}').items.filter(x => !String(x.url).startsWith('file:')).map(x => x.url)
      );
      assert.deepEqual(
        afterStalePull,
        ['https://www.youtube.com/watch?v=vidRemote444', 'https://www.youtube.com/watch?v=vidNewest555'],
        'older remote library snapshot must NEVER revert a newer local library state on Case A pull'
      );
      const serverAfterStale = sb.decryptPayload(mock.itemsByUser.get('ui-user').get('library').ciphertext, keyBuf);
      assert.deepEqual(
        JSON.parse(serverAfterStale.deck_yt_queue_v1).items.map(x => x.url),
        ['https://www.youtube.com/watch?v=vidRemote444', 'https://www.youtube.com/watch?v=vidNewest555'],
        'cloud server must immediately converge back to the newer local library state after blocking a stale Case A revert'
      );
    });

    await check('Default speed settings and playback prefs sync live into Settings DOM without clobbering', async () => {
      const crypto = require('node:crypto');
      const sb = require('../../main-modules/supabase-sync');
      const meta = mock.metaByUser.get('ui-user');
      const keyBuf = await sb.deriveKeyAsync('my-deck-sync-passphrase', meta.kdf_salt, meta.kdf_params);

      // Push remote settings with speedYoutube=1.75, speedLocal=2 and remote resume with platform/channel speeds
      const setRow = mock.itemsByUser.get('ui-user').get('settings');
      const remoteSet = Object.assign({}, (await page.evaluate(() => window.__deck25.cloudSync.collect().rendererBuckets.settings)), {
        speedYoutube: 1.75,
        speedLocal: 2,
        defaultQualityYoutube: '1080'
      });
      const encSet = sb.encryptPayload(remoteSet, keyBuf);
      mock.itemsByUser.get('ui-user').set('settings', {
        user_id: 'ui-user',
        bucket: 'settings',
        revision: ((setRow && setRow.revision) || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(remoteSet)).digest('hex'),
        ciphertext: encSet.ciphertext,
        byte_size: encSet.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date().toISOString()
      });

      // Local has a channel speed; remote has another channel speed + twitch platform speed
      await page.evaluate(() => {
        localStorage.setItem('deck_speed_defaults_v1', JSON.stringify({ plat: { kick: 1.25 }, chan: { 'youtube:localch': { v: 1.5, name: 'LocalCh' } } }));
      });
      const resRow = mock.itemsByUser.get('ui-user').get('resume');
      const remoteRes = {
        deck_speed_defaults_v1: JSON.stringify({ plat: { twitch: 1.5, youtube: 1.75, local: 2 }, chan: { 'youtube:remotech': { v: 2, name: 'RemoteCh' } } })
      };
      const encRes = sb.encryptPayload(remoteRes, keyBuf);
      mock.itemsByUser.get('ui-user').set('resume', {
        user_id: 'ui-user',
        bucket: 'resume',
        revision: ((resRow && resRow.revision) || 1) + 1,
        content_hash: crypto.createHash('sha256').update(JSON.stringify(remoteRes)).digest('hex'),
        ciphertext: encRes.ciphertext,
        byte_size: encRes.byteSize,
        updated_by: 'laptop-3050',
        updated_at: new Date().toISOString()
      });

      await page.evaluate(() => window.__deck25.cloudSync.syncNow({ force: false }));
      const synced = await page.evaluate(() => ({
        sy: document.getElementById('setSpeedYoutube')?.value,
        sl: document.getElementById('setSpeedLocal')?.value,
        qy: document.getElementById('setDefaultQualityYoutube')?.value,
        pbYt: document.getElementById('pbPlatSpeed-youtube')?.value,
        pbLoc: document.getElementById('pbPlatSpeed-local')?.value,
        pbTw: document.getElementById('pbPlatSpeed-twitch')?.value,
        spd: JSON.parse(localStorage.getItem('deck_speed_defaults_v1') || '{}')
      }));
      assert.equal(synced.sy, '1.75', 'setSpeedYoutube DOM must update immediately on pull');
      assert.equal(synced.sl, '2', 'setSpeedLocal DOM must update immediately on pull');
      assert.equal(synced.qy, '1080', 'setDefaultQualityYoutube DOM must update immediately on pull');
      assert.equal(synced.pbYt, '1.75', 'pbPlatSpeed-youtube must update immediately on pull');
      assert.equal(synced.pbLoc, '2', 'pbPlatSpeed-local must update immediately on pull');
      assert.equal(synced.pbTw, '1.5', 'pbPlatSpeed-twitch must update immediately on pull');
      assert.equal(synced.spd.chan['youtube:localch']?.v, 1.5, 'local channel speed must survive conflict merge');
      assert.equal(synced.spd.chan['youtube:remotech']?.v, 2, 'remote channel speed must arrive on conflict merge');
    });

    await check('Hard reload preserves connected state with 0 page errors', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__deckReady === true, null, { timeout: 30000 });
      await page.waitForTimeout(600);
      const st = await page.evaluate(() => window.__deck25.cloudSync.status());
      assert.equal(st.signedIn, true);
      assert.equal(st.unlocked, true);
      assert.equal(st.enabled, true);
      assert.deepEqual(errors, []);
    });

    fs.writeFileSync(path.join(OUT, 'verification.json'), JSON.stringify({ ok: true, passed: checks.length, checks, errors }, null, 2));
    console.log('PASS ' + checks.length + ' Supabase cloud sync UI checks');
  } catch (e) {
    failed = true;
    await page.screenshot({ path: path.join(OUT, 'failure.png') }).catch(() => {});
    console.error(e);
  } finally {
    const closed = await Promise.race([
      app.close().then(() => true).catch(() => true),
      new Promise(r => setTimeout(() => r(false), 12000))
    ]);
    if (!closed) { try { app.process().kill('SIGKILL'); } catch (_) {} }
    await mock.close();
    fs.rmSync(PROFILE, { recursive: true, force: true });
    process.exit(failed ? 1 : 0);
  }
})();
