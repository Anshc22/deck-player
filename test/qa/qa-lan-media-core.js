'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const {
  createLanMedia,
  parseRangeHeader,
  sanitizeSegment,
  safeTokenEqual
} = require('../../main-modules/lan-media');

function reqRaw(urlStr, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: (headers && headers._method) || 'GET',
      headers: (() => {
        const h = Object.assign({}, headers || {});
        delete h._method;
        return h;
      })()
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks)
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('lan-media helpers: parseRangeHeader, sanitizeSegment, safeTokenEqual', () => {
  assert.deepEqual(parseRangeHeader('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseRangeHeader('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseRangeHeader('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRangeHeader('bytes=2000-3000', 1000), { invalid: true });
  assert.deepEqual(parseRangeHeader('bytes=500-100', 1000), { invalid: true });
  assert.equal(parseRangeHeader('', 1000), null);

  assert.equal(sanitizeSegment('../evil\\name?.mkv'), 'evil name .mkv');
  assert.equal(sanitizeSegment('..', 'fallback'), 'fallback');
  assert.equal(safeTokenEqual('abc123', 'abc123'), true);
  assert.equal(safeTokenEqual('abc123', 'abc124'), false);
  assert.equal(safeTokenEqual('short', 'muchlonger'), false);
});

test('lan-media server: auth 401, allowlist 404, 200/HEAD/206/416, CORS, sidecar subtitle', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-core-'));
  const srvDir = path.join(tmp, 'srv');
  const mediaDir = path.join(tmp, 'media');
  fs.mkdirSync(srvDir, { recursive: true });
  fs.mkdirSync(mediaDir, { recursive: true });

  const payload = crypto.randomBytes(64 * 1024);
  const videoPath = path.join(mediaDir, 'TestShow.S01E01.1080p.mkv');
  const subPath = path.join(mediaDir, 'TestShow.S01E01.1080p.srt');
  const secretPath = path.join(mediaDir, 'secret.txt');
  fs.writeFileSync(videoPath, payload);
  fs.writeFileSync(subPath, '1\n00:00:01,000 --> 00:00:03,000\nHello from LAN!\n', 'utf8');
  fs.writeFileSync(secretPath, 'DO_NOT_EXPOSE', 'utf8');

  const lan = createLanMedia({
    userDataDir: srvDir,
    deviceName: 'HOST-A',
    disableUdp: true
  });

  try {
    const info = await lan.start();
    assert.equal(info.ok, true);
    assert.ok(info.port > 0);
    assert.ok(info.token.length >= 32);

    const reg = lan.registerCatalog([
      { url: pathToFileURL(videoPath).href, title: 'TestShow · S01E01', show: 'TestShow', season: 1, episode: 1, epTag: 'S01E01', quality: '1080P' },
      { url: pathToFileURL(secretPath).href, title: 'Secret txt' } // non-media extension must be rejected
    ]);
    assert.equal(reg.count, 1, 'non-media .txt must never be registered');

    const base = `http://127.0.0.1:${info.port}`;

    // 1. Missing or wrong token => 401
    const unauth = await reqRaw(`${base}/lan/ping`);
    assert.equal(unauth.status, 401);
    const wrongTok = await reqRaw(`${base}/lan/catalog`, { 'X-Deck-Token': 'wrong-token' });
    assert.equal(wrongTok.status, 401);

    // 2. Authorized ping + catalog
    const ping = await reqRaw(`${base}/lan/ping`, { 'X-Deck-Token': info.token });
    assert.equal(ping.status, 200);
    assert.equal(ping.headers['access-control-allow-origin'], '*');
    const catRes = await reqRaw(`${base}/lan/catalog`, { 'X-Deck-Token': info.token });
    assert.equal(catRes.status, 200);
    const cat = JSON.parse(catRes.body.toString('utf8'));
    assert.equal(cat.items.length, 1);
    const item = cat.items[0];
    assert.equal(item.size, payload.length);
    assert.equal(item.subs.length, 1);
    assert.equal(item.subs[0].name, 'TestShow.S01E01.1080p.srt');

    // 3. Full GET + HEAD + 206 Partial Content + 416 Invalid Range
    const streamUrl = `${base}/lan/stream/${item.id}/${encodeURIComponent(item.fileName)}?token=${info.token}`;
    const headRes = await reqRaw(streamUrl, { _method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(Number(headRes.headers['content-length']), payload.length);
    assert.equal(headRes.headers['accept-ranges'], 'bytes');

    const r206 = await reqRaw(streamUrl, { Range: 'bytes=1024-2047' });
    assert.equal(r206.status, 206);
    assert.equal(r206.headers['content-range'], `bytes 1024-2047/${payload.length}`);
    assert.deepEqual(r206.body, payload.subarray(1024, 2048));

    const r416 = await reqRaw(streamUrl, { Range: 'bytes=999999-1000000' });
    assert.equal(r416.status, 416);

    // 4. Unknown ID / traversal => 404
    const miss = await reqRaw(`${base}/lan/stream/deadbeef/nope.mkv`, { 'X-Deck-Token': info.token });
    assert.equal(miss.status, 404);

    // 5. Sidecar subtitle serving + traversal blocked
    const subOk = await reqRaw(`${base}/lan/sub/${item.id}/${encodeURIComponent(item.subs[0].name)}`, { 'X-Deck-Token': info.token });
    assert.equal(subOk.status, 200);
    assert.match(subOk.body.toString('utf8'), /Hello from LAN!/);

    const subBad = await reqRaw(`${base}/lan/sub/${item.id}/secret.txt`, { 'X-Deck-Token': info.token });
    assert.equal(subBad.status, 404);
    const subTrav = await reqRaw(`${base}/lan/sub/${item.id}/..%2Fsecret.txt`, { 'X-Deck-Token': info.token });
    assert.equal(subTrav.status, 404);
  } finally {
    lan.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('lan-media probePeers (parallel multi-IP) & resumable 206 download + sidecar subtitles', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-xfer-'));
  const dirA = path.join(tmp, 'a');
  const dirB = path.join(tmp, 'b');
  const mediaA = path.join(tmp, 'mediaA');
  const dlDirB = path.join(tmp, 'downloadsB');
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });
  fs.mkdirSync(mediaA, { recursive: true });

  const payload = crypto.randomBytes(256 * 1024);
  const shaExpected = crypto.createHash('sha256').update(payload).digest('hex');
  const videoPath = path.join(mediaA, 'Bosch.S03E02.1080p.mkv');
  const subPath = path.join(mediaA, 'Bosch.S03E02.1080p.srt');
  fs.writeFileSync(videoPath, payload);
  fs.writeFileSync(subPath, '1\n00:00:00,500 --> 00:00:02,000\nSubtitle transferred!\n', 'utf8');

  const progressEvents = [];
  const peerA = createLanMedia({ userDataDir: dirA, deviceName: 'LAPTOP-3050', disableUdp: true });
  const peerB = createLanMedia({
    userDataDir: dirB,
    deviceName: 'DESKTOP-MAIN',
    disableUdp: true,
    defaultTransfersDir: dlDirB,
    onProgress: (ev) => progressEvents.push(ev)
  });

  try {
    const infoA = await peerA.start();
    peerA.registerCatalog([{
      url: pathToFileURL(videoPath).href,
      title: 'Bosch · S03E02',
      show: 'Bosch',
      season: 3,
      episode: 2,
      epTag: 'S03E02',
      quality: '1080P'
    }]);

    await peerB.start();

    // Probe with a dead IP + live 127.0.0.1 in parallel
    const probe = await peerB.probePeers([{
      peerId: infoA.peerId,
      deviceName: 'LAPTOP-3050',
      ips: ['192.0.2.1', '127.0.0.1'],
      port: infoA.port,
      token: infoA.token
    }]);
    assert.equal(probe.ok, true);
    assert.equal(probe.peers.length, 1);
    const found = probe.peers[0];
    assert.equal(found.online, true);
    assert.equal(found.ip, '127.0.0.1');
    assert.equal(found.items.length, 1);
    const remoteItem = found.items[0];

    // Pre-create a half-downloaded .part file to prove HTTP 206 resume works seamlessly
    const showDir = path.join(dlDirB, 'Bosch');
    fs.mkdirSync(showDir, { recursive: true });
    const partFile = path.join(showDir, remoteItem.fileName + '.part');
    fs.writeFileSync(partFile, payload.subarray(0, 100 * 1024));

    const dl = await peerB.downloadFromPeer({
      baseUrl: found.baseUrl,
      token: found.token,
      fileId: remoteItem.id,
      fileName: remoteItem.fileName,
      show: 'Bosch',
      subs: remoteItem.subs,
      size: remoteItem.size
    });
    assert.equal(dl.ok, true, 'Resumed download must succeed: ' + JSON.stringify(dl));
    assert.equal(fs.existsSync(partFile), false, '.part file must be renamed atomically');
    assert.equal(fs.existsSync(dl.destPath), true, 'Final video file must exist');
    const shaActual = crypto.createHash('sha256').update(fs.readFileSync(dl.destPath)).digest('hex');
    assert.equal(shaActual, shaExpected, 'Resumed file SHA-256 must match source byte-for-byte');
    assert.equal(dl.subsDownloaded.length, 1, 'Sidecar subtitle must also be downloaded');
    assert.match(fs.readFileSync(dl.subsDownloaded[0], 'utf8'), /Subtitle transferred!/);
    assert.ok(progressEvents.some(e => e.status === 'done' && e.pct === 100), 'Progress callback must emit done');
  } finally {
    peerA.stop();
    peerB.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('lan-media Cloud Sync account binding (403 on signed-out / mismatch) & device rename', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-acct-'));
  const dirA = path.join(tmp, 'a');
  const dirB = path.join(tmp, 'b');
  const dirC = path.join(tmp, 'c');
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });
  fs.mkdirSync(dirC, { recursive: true });

  let acctA = { signedIn: true, userId: 'acct-user-001', email: 'ansh@example.com' };
  const acctSame = { signedIn: true, userId: 'acct-user-001', email: 'ansh@example.com' };
  const acctOther = { signedIn: true, userId: 'acct-user-999', email: 'stranger@example.com' };

  const peerA = createLanMedia({ userDataDir: dirA, deviceName: 'LAPTOP-RAW', disableUdp: true, requireSyncAccount: true, getSyncAccount: () => acctA });
  const peerB = createLanMedia({ userDataDir: dirB, deviceName: 'DESKTOP-MAIN', disableUdp: true, requireSyncAccount: true, getSyncAccount: () => acctSame });
  const peerC = createLanMedia({ userDataDir: dirC, deviceName: 'STRANGER-PC', disableUdp: true, requireSyncAccount: true, getSyncAccount: () => acctOther });

  try {
    const infoA = await peerA.start();
    await peerB.start();
    await peerC.start();
    const baseA = `http://127.0.0.1:${infoA.port}`;

    // 1. Valid token WITHOUT account header => 403
    const noAcct = await reqRaw(`${baseA}/lan/ping`, { 'X-Deck-Token': infoA.token });
    assert.equal(noAcct.status, 403, 'Missing Cloud Sync account header must be rejected with 403');

    // 2. Valid token WITH different account => 403 + probePeers rejects
    const wrongAcct = await reqRaw(`${baseA}/lan/ping`, { 'X-Deck-Token': infoA.token, 'X-Deck-Account': peerC.getSelfInfo().accountTag });
    assert.equal(wrongAcct.status, 403, 'Different Cloud Sync account must be rejected with 403');
    const badProbe = await peerC.probePeers([{ peerId: infoA.peerId, deviceName: 'LAPTOP-RAW', ips: ['127.0.0.1'], port: infoA.port, token: infoA.token, accountTag: infoA.accountTag }]);
    assert.equal(badProbe.peers[0].online, false);
    assert.equal(badProbe.peers[0].accountMismatch, true);

    // 3. Same Cloud Sync account => 200 + live device rename propagates cleanly
    const ren = peerA.setDeviceName('3050 Gaming Laptop');
    assert.equal(ren.deviceName, '3050 Gaming Laptop');
    const okProbe = await peerB.probePeers([{ peerId: infoA.peerId, deviceName: 'LAPTOP-RAW', ips: ['127.0.0.1'], port: infoA.port, token: infoA.token, accountTag: infoA.accountTag }]);
    assert.equal(okProbe.peers[0].online, true);
    assert.equal(okProbe.peers[0].deviceName, '3050 Gaming Laptop');

    // 4. Host signs out of Cloud Sync => 403 immediately
    acctA = { signedIn: false, userId: '', email: '' };
    const signedOutRes = await reqRaw(`${baseA}/lan/ping`, { 'X-Deck-Token': infoA.token, 'X-Deck-Account': peerB.getSelfInfo().accountTag });
    assert.equal(signedOutRes.status, 403, 'Signed-out host must refuse LAN requests');
  } finally {
    peerA.stop();
    peerB.stop();
    peerC.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('lan-media same-hostname PCs connect cleanly by peerId and deleted peers are ignored', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-samehost-'));
  const dirA = path.join(tmp, 'a');
  const dirB = path.join(tmp, 'b');
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });

  const acct = { signedIn: true, userId: 'same-user-123', email: 'ansh@example.com' };
  const surface = createLanMedia({ userDataDir: dirA, deviceName: 'Ansh', disableUdp: true, requireSyncAccount: true, getSyncAccount: () => acct });
  const laptop3050 = createLanMedia({ userDataDir: dirB, deviceName: 'Ansh', disableUdp: true, requireSyncAccount: true, getSyncAccount: () => acct });
  try {
    const infoA = await surface.start();
    const infoB = await laptop3050.start();
    assert.notEqual(infoA.peerId, infoB.peerId, 'Each PC must have a distinct peerId even with identical hostnames');

    const probe = await surface.probePeers([
      { peerId: infoB.peerId, deviceName: 'Ansh', ips: ['127.0.0.1'], port: infoB.port, token: infoB.token, accountTag: infoB.accountTag },
      { peerId: 'removed-peer-1', deviceName: 'Old PC', deleted: true, updatedAt: Date.now() }
    ]);
    assert.equal(probe.peers.length, 1, 'Deleted peers must be excluded and same-hostname remote peer must be kept');
    assert.equal(probe.peers[0].peerId, infoB.peerId);
    assert.equal(probe.peers[0].online, true, 'Two PCs both named "Ansh" must connect online by peerId');
    assert.ok(probe.peers[0].arch, 'Peer response must include arch for disambiguation');
  } finally {
    surface.stop();
    laptop3050.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('lan-media tracks active host outbound streams, exposes /lan/status, revokes on host stop, and clears on stream-bye', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-lan-host-ctrl-'));
  const dirHost = path.join(tmp, 'host');
  fs.mkdirSync(dirHost, { recursive: true });
  const videoPath = path.join(tmp, 'Cracker.S01E01.1080p.mp4');
  fs.writeFileSync(videoPath, crypto.randomBytes(64 * 1024));

  const activityEvents = [];
  const host = createLanMedia({
    userDataDir: dirHost,
    deviceName: 'Studio Desktop',
    disableUdp: true,
    onActivity: (ev) => activityEvents.push(ev)
  });

  try {
    const info = await host.start();
    host.registerCatalog([{
      url: pathToFileURL(videoPath).href,
      title: 'Cracker · S01E01',
      show: 'Cracker',
      season: 1,
      episode: 1,
      epTag: 'S01E01',
      quality: '1080P'
    }]);
    const base = `http://127.0.0.1:${info.port}`;
    const catRes = await reqRaw(`${base}/lan/catalog`, { 'X-Deck-Token': info.token });
    const fileId = JSON.parse(catRes.body.toString('utf8')).items[0].id;

    // 1. Client streams a byte range with client name + sid
    const sid = 'st-test-001';
    const stRes = await reqRaw(
      `${base}/lan/stream/${fileId}/Cracker.S01E01.1080p.mp4?token=${encodeURIComponent(info.token)}&client=${encodeURIComponent('Surface Laptop')}&clientId=lan-surface-1&sid=${sid}&kind=stream`,
      { Range: 'bytes=0-16383' }
    );
    assert.equal(stRes.status, 206);
    assert.equal(stRes.body.length, 16384);

    // 2. Host summary + /lan/status both report the active outbound stream
    const active = host.getOutboundStreamsSummary();
    assert.equal(active.length, 1);
    assert.equal(active[0].id, sid);
    assert.equal(active[0].hostDeviceName, 'Studio Desktop');
    assert.equal(active[0].clientName, 'Surface Laptop');
    assert.equal(active[0].show, 'Cracker');
    assert.equal(active[0].epTag, 'S01E01');
    assert.equal(active[0].bytesSent, 16384);
    assert.ok(activityEvents.some(e => e.activeStreams && e.activeStreams.length === 1), 'onActivity must fire when stream starts');

    const statusRes = await reqRaw(`${base}/lan/status`, { 'X-Deck-Token': info.token });
    assert.equal(statusRes.status, 200);
    const statusJson = JSON.parse(statusRes.body.toString('utf8'));
    assert.equal(statusJson.activeStreams.length, 1);
    assert.equal(statusJson.activeStreams[0].clientName, 'Surface Laptop');

    // 3. Host turns off the stream -> removed immediately & subsequent requests with same sid get 403 revoked
    const stopped = host.stopOutboundStream(sid);
    assert.equal(stopped.ok, true);
    assert.equal(stopped.stopped, 1);
    assert.equal(stopped.activeStreams.length, 0);
    assert.equal(host.getOutboundStreamsSummary().length, 0);

    const retryRevoked = await reqRaw(
      `${base}/lan/stream/${fileId}/Cracker.S01E01.1080p.mp4?token=${encodeURIComponent(info.token)}&client=${encodeURIComponent('Surface Laptop')}&clientId=lan-surface-1&sid=${sid}&kind=stream`,
      { Range: 'bytes=16384-32767' }
    );
    assert.equal(retryRevoked.status, 403, 'Revoked stream session must be blocked with 403');
    assert.equal(JSON.parse(retryRevoked.body.toString('utf8')).revoked, true);

    // 4. Starting a brand-new stream session (fresh sid) works and /lan/stream-bye clears it cleanly
    const sid2 = 'st-test-002';
    const freshRes = await reqRaw(
      `${base}/lan/stream/${fileId}/Cracker.S01E01.1080p.mp4?token=${encodeURIComponent(info.token)}&client=${encodeURIComponent('Surface Laptop')}&sid=${sid2}&kind=stream`,
      { Range: 'bytes=0-4095' }
    );
    assert.equal(freshRes.status, 206);
    assert.equal(host.getOutboundStreamsSummary().length, 1);

    const byeRes = await reqRaw(`${base}/lan/stream-bye?token=${encodeURIComponent(info.token)}&sid=${sid2}`);
    assert.equal(byeRes.status, 200);
    assert.equal(host.getOutboundStreamsSummary().length, 0);
  } finally {
    host.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
