'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '../..');
const { createLanMedia } = require(path.join(ROOT, 'main-modules/lan-media'));
const supabaseSync = require(path.join(ROOT, 'main-modules/supabase-sync'));

test('#2 main.js imports dialog from electron', () => {
  const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const firstLine = src.split(/\r?\n/)[0];
  assert.match(firstLine, /\bdialog\b/, 'main.js top-level electron import must include dialog');
});

test('#3 #4 #15 #22 lan-media: /lan/sub 404 safe, cancel removes .part, 416 auto-recovers, SSRF blocked, safeStorage encrypts token', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit25-lan-'));
  const mediaDir = path.join(dir, 'media');
  const dlDir = path.join(dir, 'downloads');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(dlDir, { recursive: true });

  const mediaFile = path.join(mediaDir, 'Demo.S01E01.mkv');
  const subFile = path.join(mediaDir, 'Demo.S01E01.srt');
  const payload = Buffer.alloc(256 * 1024, 0x41);
  fs.writeFileSync(mediaFile, payload);
  fs.writeFileSync(subFile, '1\n00:00:01,000 --> 00:00:02,000\nHello\n', 'utf8');

  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('ENC:' + s, 'utf8'),
    decryptString: (b) => b.toString('utf8').replace(/^ENC:/, '')
  };

  const host = createLanMedia({
    userDataDir: path.join(dir, 'host-ud'),
    deviceName: 'HostPC',
    bindHost: '127.0.0.1',
    enableUdp: false,
    safeStorage: fakeSafeStorage
  });
  const client = createLanMedia({
    userDataDir: path.join(dir, 'client-ud'),
    deviceName: 'ClientPC',
    bindHost: '127.0.0.1',
    enableUdp: false,
    safeStorage: fakeSafeStorage
  });

  try {
    const info = await host.start();
    // #22: token on disk is encrypted via safeStorage
    const savedPeer = JSON.parse(fs.readFileSync(path.join(dir, 'host-ud', 'deck-lan-peer.json'), 'utf8'));
    assert.ok(savedPeer.token.startsWith('enc:'), 'LAN token must be stored encrypted when safeStorage is available');

    const reg = host.registerCatalog([{ url: pathToFileURL(mediaFile).href, title: 'Demo S01E01' }]);
    assert.equal(reg.count, 1);

    const baseUrl = `http://127.0.0.1:${info.port}`;
    const catRes = await fetch(`${baseUrl}/lan/catalog`, { headers: { 'X-Deck-Token': info.token } });
    const cat = await catRes.json();
    const item = cat.items[0];
    assert.equal(item.subs.length, 1);

    // #3: deleting sidecar sub after registration returns clean 404 without crashing server
    fs.unlinkSync(subFile);
    const subRes = await fetch(`${baseUrl}/lan/sub/${item.id}/${encodeURIComponent(item.subs[0].name)}`, { headers: { 'X-Deck-Token': info.token } });
    assert.equal(subRes.status, 404);

    // #22: SSRF — public internet URL must be rejected
    const ssrfRes = await client.downloadFromPeer({
      baseUrl: 'http://example.com:8080',
      token: info.token,
      fileId: item.id,
      fileName: 'Demo.S01E01.mkv',
      destDir: dlDir
    });
    assert.equal(ssrfRes.ok, false);
    assert.match(ssrfRes.error, /Refused non-LAN/i);

    // #15: Stale oversized .part causing HTTP 416 auto-recovers and completes cleanly
    const partPath = path.join(dlDir, 'Demo.S01E01.mkv.part');
    fs.writeFileSync(partPath, Buffer.alloc(payload.length + 4096, 0x42));
    const res416 = await client.downloadFromPeer({
      baseUrl,
      token: info.token,
      fileId: item.id,
      fileName: 'Demo.S01E01.mkv',
      destDir: dlDir,
      size: 0 // omit expectedSize so existingBytes triggers 416 from host
    });
    assert.equal(res416.ok, true, 'HTTP 416 on stale .part must auto-recover');
    assert.equal(fs.statSync(res416.destPath).size, payload.length);

    // #4: Cancelling an in-flight download reports cancelled:true and deletes .part
    const slowSrv = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(1024 * 1024) });
      res.write(Buffer.alloc(4096, 0x55));
      // Hold open until cancelled
    });
    await new Promise(r => slowSrv.listen(0, '127.0.0.1', r));
    const slowPort = slowSrv.address().port;
    const cancelTid = 'dl-cancel-test';
    const dlPromise = client.downloadFromPeer({
      transferId: cancelTid,
      baseUrl: `http://127.0.0.1:${slowPort}`,
      token: 'tok',
      fileId: '0123456789abcdef',
      fileName: 'Slow.mkv',
      destDir: dlDir
    });
    await new Promise(r => setTimeout(r, 80));
    const cRes = client.cancelDownload(cancelTid);
    assert.equal(cRes.ok, true);
    const dlOut = await dlPromise;
    await new Promise(r => setTimeout(r, 150));
    slowSrv.close();
    assert.equal(dlOut.ok, false);
    assert.equal(dlOut.cancelled, true, 'Cancelled download must report cancelled:true, not error');
    assert.equal(fs.existsSync(path.join(dlDir, 'Slow.mkv.part')), false, 'Cancelled .part file must be removed');
  } finally {
    host.stop();
    client.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('#14 supabase-sync: Case C ai_usage merges both devices events and force:true pushes unchanged buckets', async () => {
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit25-syncA-'));
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-audit25-syncB-'));
  const store = new Map();
  let revSeq = 1;
  const fakeFetch = async (url, opts) => {
    const u = new URL(url);
    const method = (opts && opts.method) || 'GET';
    if (u.pathname === '/rest/v1/deck_sync_meta') {
      if (method === 'GET') return { ok: true, status: 200, text: async () => JSON.stringify([]) };
      return { ok: true, status: 201, text: async () => '' };
    }
    if (u.pathname === '/rest/v1/deck_sync_items') {
      if (method === 'GET') {
        const bMatch = u.searchParams.get('bucket');
        const rows = bMatch ? [store.get(bMatch.replace(/^eq\./, ''))].filter(Boolean) : Array.from(store.values());
        return { ok: true, status: 200, text: async () => JSON.stringify(rows) };
      }
      if (method === 'POST') {
        const body = JSON.parse(opts.body);
        const row = Object.assign({}, body, { revision: revSeq++, updated_at: new Date().toISOString() });
        store.set(row.bucket, row);
        return { ok: true, status: 201, text: async () => '' };
      }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({}) };
  };

  try {
    const mk = (ud) => {
      const s = supabaseSync.create({ userDataDir: ud, fetchFn: fakeFetch });
      s.configure({ url: 'https://demo.supabase.co', anonKey: 'anon-demo-key' });
      // Seed signed-in unlocked state via internal vault unlock helper
      const stateFile = path.join(ud, 'deck-sync-state.json');
      const cur = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      cur.accessToken = 'tok'; cur.userId = 'u1'; cur.email = 'u@e.com'; cur.enabled = true;
      cur.includeAiUsage = true; cur.expiresAt = Date.now() + 3600000;
      cur.derivedKeyB64 = Buffer.alloc(32, 7).toString('base64');
      fs.writeFileSync(stateFile, JSON.stringify(cur));
      return supabaseSync.create({ userDataDir: ud, fetchFn: fakeFetch });
    };

    fs.writeFileSync(path.join(dirA, 'deck-ai-usage.json'), JSON.stringify({ events: [{ id: 'ev1', ts: 1000, model: 'm1' }] }));
    fs.writeFileSync(path.join(dirB, 'deck-ai-usage.json'), JSON.stringify({ events: [{ id: 'ev2', ts: 2000, model: 'm2' }] }));

    const a = mk(dirA);
    const b = mk(dirB);
    const r1 = await a.syncNow({ rendererBuckets: { favorites: { items: [] } } });
    assert.equal(r1.ok, true);
    assert.ok(r1.pushed.includes('ai_usage'));

    // Device B has its own local ev2 while remote has ev1 -> Case C must merge BOTH
    const r2 = await b.syncNow({ rendererBuckets: { favorites: { items: [] } } });
    assert.equal(r2.ok, true);
    const bDisk = JSON.parse(fs.readFileSync(path.join(dirB, 'deck-ai-usage.json'), 'utf8'));
    const ids = (bDisk.events || []).map(e => e.id).sort();
    assert.deepEqual(ids, ['ev1', 'ev2'], 'Case C ai_usage conflict must preserve both devices events');

    // force: true pushes unchanged buckets
    const r3 = await b.syncNow({ force: true, rendererBuckets: { favorites: { items: [] } } });
    assert.equal(r3.ok, true);
    assert.ok(r3.pushed.includes('favorites'), 'force: true must push unchanged local buckets');
  } finally {
    fs.rmSync(dirA, { recursive: true, force: true });
    fs.rmSync(dirB, { recursive: true, force: true });
  }
});

test('#19b playable.embeddedSubs preserves sdh flag & #24 fetch-json normalizes path traversal', () => {
  const playableSrc = fs.readFileSync(path.join(ROOT, 'main-modules/playable.js'), 'utf8');
  assert.match(playableSrc, /forced:\s*s\.forced,\s*sdh:\s*!!s\.sdh/, 'embeddedSubs must forward sdh flag');

  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(mainSrc, /const normalizedTarget = parsedUrl\.origin \+ parsedUrl\.pathname;/, 'fetch-json must check normalized origin+pathname');
  assert.match(mainSrc, /playable:\s*\['playable'\]/, 'deck-disk-usage must include playable cache');

  const offlineSrc = fs.readFileSync(path.join(ROOT, 'main-modules/offline-dl.js'), 'utf8');
  assert.match(offlineSrc, /if \(e && e\.file && insideDir\(dir\(\), e\.file\)\)/, 'dl-delete must enforce insideDir');
});

test('#46 lan-media /lan/thumb/:fileId serves JPEG gated by token + #43/#51 async I/O', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-thumb-'));
  const vidPath = path.join(tmp, 'Show.S01E01.mp4');
  fs.writeFileSync(vidPath, Buffer.from('0123456789abcdef'));
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  const lan = createLanMedia({
    userDataDir: tmp,
    deviceName: 'ThumbHost',
    bindHost: '127.0.0.1',
    port: 0,
    disableUdp: true,
    makeThumb: async () => ({ ok: true, data: 'data:image/jpeg;base64,' + fakeJpeg.toString('base64') })
  });
  try {
    const self = await lan.start();
    lan.registerCatalog([{ path: vidPath, title: 'Show S01E01' }]);
    const cat = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${self.port}/lan/catalog?token=${self.token}`, (res) => {
        const c = []; res.on('data', d => c.push(d)); res.on('end', () => resolve(JSON.parse(Buffer.concat(c).toString('utf8'))));
      }).on('error', reject);
    });
    const fid = cat.items[0].id;
    const unauth = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${self.port}/lan/thumb/${fid}.jpg`, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
    });
    assert.equal(unauth, 401);
    const thumbRes = await new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${self.port}/lan/thumb/${fid}.jpg?token=${self.token}`, (res) => {
        const c = []; res.on('data', d => c.push(d));
        res.on('end', () => resolve({ status: res.statusCode, ct: res.headers['content-type'], body: Buffer.concat(c) }));
      }).on('error', reject);
    });
    assert.equal(thumbRes.status, 200);
    assert.equal(thumbRes.ct, 'image/jpeg');
    assert.deepEqual(thumbRes.body, fakeJpeg);
  } finally {
    lan.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(mainSrc, /await fs\.promises\.writeFile\(file, buf\)/, 'save-recording must use async writeFile');
  assert.match(mainSrc, /backups:\s*\['backups'\]/, 'deck-disk-usage must include backups');
  const localSrc = fs.readFileSync(path.join(ROOT, 'main-modules/local-media.js'), 'utf8');
  assert.match(localSrc, /fs\.promises\.access\(file, fs\.constants\.F_OK\)/, 'local-exists-batch must use async fs.promises.access');
});
