'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { parseMediaIdentity, formatLetterboxdCsv, createScrobbler } = require('../../main-modules/scrobble');

test('parseMediaIdentity parses SxxExx, 1x02, anime absolute, and movies with year', () => {
  const ep1 = parseMediaIdentity('file:///D:/TV/Severance.S02E04.1080p.WEB-DL.mkv');
  assert.equal(ep1.kind, 'episode');
  assert.equal(ep1.show, 'Severance');
  assert.equal(ep1.season, 2);
  assert.equal(ep1.episode, 4);
  assert.equal(ep1.key, 'ep:severance:s02e04');

  const ep2 = parseMediaIdentity('C:\\Anime\\[SubsPlease] Frieren - 08 (1080p) [ABC123].mkv');
  assert.equal(ep2.kind, 'episode');
  assert.equal(ep2.show, 'Frieren');
  assert.equal(ep2.season, 1);
  assert.equal(ep2.episode, 8);
  assert.equal(ep2.key, 'ep:frieren:s01e08');

  const mv = parseMediaIdentity('D:\\Movies\\Dune.Part.Two.2024.2160p.BluRay.x265.mkv');
  assert.equal(mv.kind, 'movie');
  assert.equal(mv.title, 'Dune Part Two');
  assert.equal(mv.year, 2024);
  assert.equal(mv.key, 'movie:dune-part-two:2024');
});

test('scrobbler sends Trakt + MAL payloads, deduplicates, queues on 503, retries, and exports Letterboxd CSV', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-scrobble-test-'));
  const calls = [];
  let failTrakt = false;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, headers: req.headers, body: raw });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/trakt/scrobble/stop') {
        if (failTrakt) { res.statusCode = 503; res.end('{"error":"busy"}'); return; }
        res.statusCode = 201;
        res.end('{"id":1}');
        return;
      }
      if (req.url.startsWith('/mal/anime?')) {
        res.statusCode = 200;
        res.end(JSON.stringify({ data: [{ node: { id: 52991, title: 'Frieren' } }] }));
        return;
      }
      if (req.url === '/mal/anime/52991/my_list_status' && req.method === 'PUT') {
        res.statusCode = 200;
        res.end(JSON.stringify({ status: 'watching', num_watched_episodes: 8 }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const scrobbler = createScrobbler({
      userDataDir: dir,
      endpoints: {
        traktBase: `http://127.0.0.1:${port}/trakt`,
        malBase: `http://127.0.0.1:${port}/mal`
      }
    });
    scrobbler.setConfig({
      enabled: true,
      minPercent: 85,
      trakt: { enabled: true, clientId: 'cid-1', accessToken: 'tok-1' },
      mal: { enabled: true, accessToken: 'mal-tok-1' },
      letterboxd: { enabled: true }
    });

    // Below threshold skips
    const skipped = await scrobbler.record({ url: 'file:///Frieren - 08.mkv', percent: 40 });
    assert.equal(skipped.skipped, true);

    // Episode hits both Trakt and MAL
    const r1 = await scrobbler.record({ url: 'file:///Frieren - 08.mkv', percent: 95 });
    assert.equal(r1.ok, true);
    assert.equal(r1.results.find(x => x.service === 'trakt').ok, true);
    assert.equal(r1.results.find(x => x.service === 'mal').animeId, 52991);

    // Duplicate within 24h is skipped
    const dup = await scrobbler.record({ url: 'file:///Frieren - 08.mkv', percent: 100 });
    assert.equal(dup.results.every(x => x.skipped && x.reason === 'duplicate'), true);

    // Movie records Letterboxd diary + Trakt (queues Trakt on 503, then retries cleanly)
    failTrakt = true;
    const mv = await scrobbler.record({ url: 'file:///Dune.Part.Two.2024.mkv', percent: 100 });
    assert.equal(mv.results.find(x => x.service === 'letterboxd').ok, true);
    assert.equal(mv.results.find(x => x.service === 'trakt').retryable, true);
    assert.equal(scrobbler.getQueue().length, 1);

    failTrakt = false;
    const retry = await scrobbler.retryQueue();
    assert.equal(retry.succeeded, 1);
    assert.equal(retry.remaining, 0);

    const csv = scrobbler.exportLetterboxdCsv();
    assert.match(csv, /^Title,Year,WatchedDate,Tags\nDune Part Two,2024,\d{4}-\d{2}-\d{2},deck-player\n$/);
    assert.equal(formatLetterboxdCsv([{ kind: 'movie', key: 'k', title: 'A, "B"', year: 2020, at: Date.UTC(2026, 10, 28) }]), 'Title,Year,WatchedDate,Tags\n"A, ""B""",2020,2026-11-28,deck-player\n');
    // Formula injection escaping
    assert.equal(formatLetterboxdCsv([{ kind: 'movie', key: 'k2', title: '=CMD|calc', year: 2021, at: Date.UTC(2026, 10, 28) }]), "Title,Year,WatchedDate,Tags\n'=CMD|calc,2021,2026-11-28,deck-player\n");
  } finally {
    await new Promise(r => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseMediaIdentity handles Unicode titles, multi-episode, 4-digit episodes, and year-in-title movies', () => {
  const jp1 = parseMediaIdentity('file:///D:/Movies/千と千尋の神隠し (2001).mkv');
  const jp2 = parseMediaIdentity('file:///D:/Movies/もののけ姫 (1997).mkv');
  assert.notEqual(jp1.key, jp2.key);
  assert.equal(jp1.year, 2001);

  const multi = parseMediaIdentity('Show.S01E01E02.1080p.mkv');
  assert.equal(multi.kind, 'episode');
  assert.equal(multi.episode, 1);

  const op = parseMediaIdentity('One Piece - 1122.mkv');
  assert.equal(op.kind, 'episode');
  assert.equal(op.episode, 1122);

  const br = parseMediaIdentity('Blade Runner 2049 (2017).mkv');
  assert.equal(br.kind, 'movie');
  assert.equal(br.title, 'Blade Runner 2049');
  assert.equal(br.year, 2017);

  const ff = parseMediaIdentity('Fast & Furious - 9 (2021).mkv');
  assert.equal(ff.kind, 'movie');
  assert.equal(ff.year, 2021);
});

test('scrobble tokens are encrypted at rest when safeStorage is available', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-scrobble-enc-'));
  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
    decryptString: (b) => Buffer.from(b).toString('utf8').replace(/^enc:/, '')
  };
  const sc = createScrobbler({ userDataDir: dir, safeStorage: fakeSafeStorage });
  sc.setConfig({ trakt: { accessToken: 'trakt-secret-123' }, mal: { accessToken: 'mal-secret-456' } });
  const raw = fs.readFileSync(path.join(dir, 'scrobble-config.json'), 'utf8');
  assert.ok(raw.includes('enc:v1:'), 'stored file uses enc:v1: prefix');
  assert.ok(!raw.includes('trakt-secret-123') && !raw.includes('mal-secret-456'), 'plaintext tokens must not appear in the stored file');
  const back = sc.getConfig();
  assert.equal(back.trakt.accessToken, 'trakt-secret-123');
  assert.equal(back.mal.accessToken, 'mal-secret-456');
  // Legacy plaintext config reads and migrates immediately to enc:v1: on disk when safeStorage is available.
  fs.writeFileSync(path.join(dir, 'scrobble-config.json'), JSON.stringify({ enabled: true, trakt: { clientId: 'cid', accessToken: 'legacy-plain' }, mal: { accessToken: 'mal-plain' } }));
  const migratedCfg = sc.getConfig();
  assert.equal(migratedCfg.trakt.accessToken, 'legacy-plain');
  assert.equal(migratedCfg.mal.accessToken, 'mal-plain');
  const migratedDisk = JSON.parse(fs.readFileSync(path.join(dir, 'scrobble-config.json'), 'utf8'));
  assert.ok(String(migratedDisk.trakt.accessToken).startsWith('enc:v1:'), 'plaintext trakt token should migrate on read');
  assert.ok(String(migratedDisk.mal.accessToken).startsWith('enc:v1:'), 'plaintext mal token should migrate on read');
  assert.ok(!JSON.stringify(migratedDisk).includes('legacy-plain'), 'plaintext trakt token must no longer be on disk');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ID #15: setConfig preserves enc:v1: tokens when safeStorage is unavailable or decrypt throws', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-scrobble-preserve-'));
  try {
    let available = true;
    let throwOnDecrypt = false;
    const dynamicSafeStorage = {
      isEncryptionAvailable: () => available,
      encryptString: (s) => Buffer.from('enc:' + s, 'utf8'),
      decryptString: (b) => {
        if (throwOnDecrypt) throw new Error('keychain locked');
        return Buffer.from(b).toString('utf8').replace(/^enc:/, '');
      }
    };
    const sc = createScrobbler({ userDataDir: dir, safeStorage: dynamicSafeStorage });
    sc.setConfig({ enabled: true, minPercent: 85, trakt: { enabled: true, clientId: 'cid', accessToken: 'keep-trakt' }, mal: { enabled: true, accessToken: 'keep-mal' } });
    const initialRaw = JSON.parse(fs.readFileSync(path.join(dir, 'scrobble-config.json'), 'utf8'));
    assert.ok(initialRaw.trakt.accessToken.startsWith('enc:v1:'));
    assert.ok(initialRaw.mal.accessToken.startsWith('enc:v1:'));

    // Transiently unavailable safeStorage + unrelated setConfig patch must preserve ciphertext
    available = false;
    sc.setConfig({ minPercent: 90, letterboxd: { enabled: true } });
    let afterUnavailable = JSON.parse(fs.readFileSync(path.join(dir, 'scrobble-config.json'), 'utf8'));
    assert.equal(afterUnavailable.minPercent, 90);
    assert.equal(afterUnavailable.trakt.accessToken, initialRaw.trakt.accessToken, 'trakt ciphertext preserved when safeStorage unavailable');
    assert.equal(afterUnavailable.mal.accessToken, initialRaw.mal.accessToken, 'mal ciphertext preserved when safeStorage unavailable');

    // Passing empty accessToken while decrypt throws must still preserve ciphertext
    available = true;
    throwOnDecrypt = true;
    sc.setConfig({ trakt: { enabled: false, accessToken: '' }, mal: { accessToken: '' } });
    const afterThrow = JSON.parse(fs.readFileSync(path.join(dir, 'scrobble-config.json'), 'utf8'));
    assert.equal(afterThrow.trakt.accessToken, initialRaw.trakt.accessToken, 'trakt ciphertext preserved when decryptString throws');
    assert.equal(afterThrow.mal.accessToken, initialRaw.mal.accessToken, 'mal ciphertext preserved when decryptString throws');

    // Once safeStorage recovers, original tokens decrypt cleanly again
    throwOnDecrypt = false;
    const recovered = sc.getConfig();
    assert.equal(recovered.trakt.accessToken, 'keep-trakt');
    assert.equal(recovered.mal.accessToken, 'keep-mal');

    // Explicit clear while safeStorage IS working still clears the token
    sc.setConfig({ trakt: { accessToken: '' } });
    assert.equal(sc.getConfig().trakt.accessToken, '');
    assert.equal(sc.getConfig().mal.accessToken, 'keep-mal');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
