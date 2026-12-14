'use strict';
// Guards audit #26/#2/#4: one outbound path for untrusted URLs.
// Predicates cover LAN/CGNAT/benchmarking/6to4/mapped forms; resolvePublic
// rejects any set containing a private address (rebinding); fetchPublic
// connects to the vetted address with the original Host header.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { isPrivateHost, isPublicHostString, resolvePublic, fetchPublic, pinnedFetch } = require('../../main-modules/fetch-public');

test('private host predicate covers LAN/CGNAT/link-local/benchmarking', () => {
  for (const h of ['127.0.0.1', '127.5.0.9', '10.0.0.8', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.1.1', '100.64.0.1', '100.127.0.1', '198.18.0.1', '198.19.0.1', '224.0.0.1', '0.0.0.0', 'localhost', 'foo.local', 'foo.lan', 'foo.home', 'foo.internal', 'intranet', '::1', 'fe80::1', 'fc00::1', 'fd12::1', '2001:db8::1', '2002:7f00:1::1', '::ffff:127.0.0.1', '::ffff:7f00:1']) {
    assert.equal(isPrivateHost(h), true, h + ' should be private');
    assert.equal(isPublicHostString(h), false, h + ' should not be public');
  }
  for (const h of ['8.8.8.8', '93.184.216.34', '172.32.0.1', '100.63.0.1', '100.128.0.1', '198.17.0.1', 'example.com', 'sub.example.co.uk', '2606:4700:4700::1111', '::ffff:808:808']) {
    assert.equal(isPrivateHost(h), false, h + ' should be public');
  }
});

test('resolvePublic rejects a set containing any private address', async () => {
  await assert.rejects(
    () => resolvePublic('rebind.example', { lookup: async () => [{ address: '93.184.216.34' }, { address: '127.0.0.1' }] }),
    /blocked private host/
  );
  const ok = await resolvePublic('good.example', { lookup: async () => [{ address: '93.184.216.34' }] });
  assert.equal(ok[0].address, '93.184.216.34');
  await assert.rejects(() => resolvePublic('10.0.0.1'), /blocked private host/);
});

test('fetchPublic pins vetted address, sends original Host, follows redirects per-hop', async () => {
  const seenHosts = [];
  const server = http.createServer((req, res) => {
    seenHosts.push(req.headers.host || '');
    if (req.url === '/redir') { res.writeHead(302, { location: '/hello' }); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('pinned-ok');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    let lookups = 0;
    const lookup = async (h) => { lookups++; assert.equal(h, 'localhost'); return [{ address: '127.0.0.1', family: 4 }]; };
    const { res, url } = await fetchPublic(`http://localhost:${port}/redir`, { allowLoopbackInitial: true, lookup });
    assert.equal(res.status, 200);
    assert.equal(url, `http://localhost:${port}/hello`);
    assert.equal(await res.text(), 'pinned-ok');
    assert.equal(lookups, 2, 'one fresh resolution per hop (no stale cache across redirects)');
    assert.deepEqual(seenHosts, [`localhost:${port}`, `localhost:${port}`], 'Host header preserved while connecting to vetted IP');
    await assert.rejects(() => fetchPublic(`http://localhost:${port}/hello`, { lookup }), /blocked private host/);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('pinnedFetch rejects non-http(s) protocols and private literals pre-connect', async () => {
  await assert.rejects(() => pinnedFetch('ftp://example.com/x'), /blocked protocol/);
  await assert.rejects(() => pinnedFetch('http://127.0.0.1:9/x'), /blocked private host/);
  await assert.rejects(() => pinnedFetch('http://[2002:7f00:1::1]/x'), /blocked private host/);
  await assert.rejects(() => pinnedFetch('https://[::ffff:7f00:1]/x'), /blocked private host/);
});

test('ID #44: IPv6 private-host expansion blocks compressed Teredo, leading-zero doc, IPv4-translated, NAT64, multicast', () => {
  for (const h of [
    '2001::1',
    '2001:0000::1',
    '2001:0db8::1',
    '2001:0002::1',
    '::ffff:0:127.0.0.1',
    '::ffff:0:8.8.8.8',
    '0:0:0:0:0:ffff:7f00:0001',
    '64:ff9b::127.0.0.1',
    '64:ff9b::8.8.8.8',
    '::',
    '0:0:0:0:0:0:0:1',
    'ff02::1',
    '::ffff:0:127.0.0.1.evil'
  ]) {
    assert.equal(isPrivateHost(h), true, h + ' should be blocked as private');
    assert.equal(isPublicHostString(h), false, h + ' should not be public');
  }
  assert.equal(isPrivateHost('2606:4700:4700::1111'), false);
  assert.equal(isPrivateHost('2001:4860:4860::8888'), false);
});

test('ID #1: non-standard status codes like HTTP 999 return a Response-compatible object without crashing', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(999, 'Request Denied', { 'content-type': 'text/plain', 'x-custom': 'yes' });
    res.end('linkedin-999-body');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const res = await pinnedFetch(`http://127.0.0.1:${port}/li`, { allowLoopback: true });
    assert.equal(res.status, 999);
    assert.equal(res.ok, false);
    assert.equal(res.headers.get('x-custom'), 'yes');
    assert.equal(await res.text(), 'linkedin-999-body');
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('ID #2: gzip, deflate, and brotli responses are transparently decompressed', async () => {
  const payload = 'hello compressed fetch-public world '.repeat(20);
  const server = http.createServer((req, res) => {
    assert.ok(String(req.headers['accept-encoding'] || '').includes('gzip'), 'Accept-Encoding defaults to gzip');
    if (req.url === '/gz') {
      const gz = zlib.gzipSync(Buffer.from(payload));
      res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': String(gz.length), 'content-type': 'text/plain' });
      res.end(gz);
      return;
    }
    if (req.url === '/br') {
      const br = zlib.brotliCompressSync(Buffer.from(payload));
      res.writeHead(200, { 'content-encoding': 'br', 'content-length': String(br.length), 'content-type': 'text/plain' });
      res.end(br);
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(payload);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const rGz = await pinnedFetch(`http://127.0.0.1:${port}/gz`, { allowLoopback: true });
    assert.equal(rGz.headers.get('content-encoding'), null);
    assert.equal(rGz.headers.get('content-length'), null);
    assert.equal(await rGz.text(), payload);

    const rBr = await pinnedFetch(`http://127.0.0.1:${port}/br`, { allowLoopback: true });
    assert.equal(rBr.headers.get('content-encoding'), null);
    assert.equal(await rBr.text(), payload);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('ID #45: cross-origin redirect strips Authorization/Cookie, 304 is not followed, POST->302 downgrades to GET', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, host: req.headers.host, auth: req.headers.authorization, cookie: req.headers.cookie, ct: req.headers['content-type'], body });
      if (req.url === '/cross') {
        const port = server.address().port;
        res.writeHead(302, { location: `http://127.0.0.1:${port}/dest` });
        res.end('redirecting');
        return;
      }
      if (req.url === '/not-mod') {
        res.writeHead(304, { location: '/dest' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('arrived');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const lookup = async () => [{ address: '127.0.0.1', family: 4 }];
    const { res, url } = await fetchPublic(`http://localhost:${port}/cross`, {
      allowLoopbackInitial: true,
      lookup,
      method: 'POST',
      headers: { Authorization: 'Bearer secret', Cookie: 'sid=123', 'Content-Type': 'application/json' },
      body: '{"x":1}'
    });
    assert.equal(res.status, 200);
    assert.equal(url, `http://127.0.0.1:${port}/dest`);
    assert.equal(await res.text(), 'arrived');
    assert.equal(seen.length, 2);
    assert.equal(seen[0].auth, 'Bearer secret');
    assert.equal(seen[0].cookie, 'sid=123');
    assert.equal(seen[1].auth, undefined, 'Authorization must be stripped cross-origin');
    assert.equal(seen[1].cookie, undefined, 'Cookie must be stripped cross-origin');
    assert.equal(seen[1].method, 'GET', 'POST redirected via 302 must downgrade to GET');
    assert.equal(seen[1].ct, undefined, 'Content-Type must be stripped on GET downgrade');
    assert.equal(seen[1].body, '', 'Body must be dropped on GET downgrade');

    // 304 with Location must NOT be followed
    const r304 = await fetchPublic(`http://localhost:${port}/not-mod`, { allowLoopbackInitial: true, lookup });
    assert.equal(r304.res.status, 304);
    assert.equal(r304.url, `http://localhost:${port}/not-mod`);
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('ID #51: aborted request rejects with AbortError / TimeoutError name', async () => {
  const server = http.createServer((_req, _res) => { /* intentionally hang */ });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 30);
    await assert.rejects(
      () => pinnedFetch(`http://127.0.0.1:${port}/hang`, { allowLoopback: true, signal: ac.signal }),
      (err) => { assert.match(String(err && err.name), /AbortError/i); return true; }
    );
    await assert.rejects(
      () => pinnedFetch(`http://127.0.0.1:${port}/hang`, { allowLoopback: true, signal: AbortSignal.timeout(40) }),
      (err) => { assert.match(String(err && err.name), /TimeoutError|AbortError/i); return true; }
    );
  } finally {
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});
