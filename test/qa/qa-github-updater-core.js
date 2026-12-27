'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const {
  createGithubUpdater,
  compareVersions,
  expectedAssetName,
  parseSha256Sums,
  extractExpectedSha256,
  buildSilentInstallCommand,
  resolveInstallerFile
} = require('../../main-modules/github-updater');

test('compareVersions handles semver, v prefix, and prereleases', () => {
  assert.ok(compareVersions('1.3.10', '1.3.9') > 0);
  assert.ok(compareVersions('v1.4.0', '1.3.9') > 0);
  assert.equal(compareVersions('v1.3.9', '1.3.9'), 0);
  assert.ok(compareVersions('1.3.9-beta.1', '1.3.9') < 0);
  assert.ok(compareVersions('1.3.9', '1.3.10') < 0);
});

test('expectedAssetName resolves all 4 edition x arch targets', () => {
  assert.equal(expectedAssetName('1.3.10', { torrentEdition: false, arch: 'x64' }), 'Deck-Setup-1.3.10-x64.exe');
  assert.equal(expectedAssetName('1.3.10', { torrentEdition: false, arch: 'arm64' }), 'Deck-Setup-1.3.10-arm64.exe');
  assert.equal(expectedAssetName('1.3.10', { torrentEdition: true, arch: 'x64' }), 'Deck-Torrents-Setup-1.3.10-x64.exe');
  assert.equal(expectedAssetName('1.3.10', { torrentEdition: true, arch: 'arm64' }), 'Deck-Torrents-Setup-1.3.10-arm64.exe');
});

test('parseSha256Sums and extractExpectedSha256 prefer digest and fall back to SHA256SUMS.txt', () => {
  const h1 = 'a'.repeat(64);
  const h2 = 'b'.repeat(64);
  const map = parseSha256Sums(`${h1}  Deck-Setup-1.3.10-x64.exe\n${h2} *Deck-Setup-1.3.10-arm64.exe\n`);
  assert.equal(map.get('Deck-Setup-1.3.10-x64.exe'), h1);
  assert.equal(map.get('Deck-Setup-1.3.10-arm64.exe'), h2);
  assert.equal(extractExpectedSha256({ name: 'Deck-Setup-1.3.10-x64.exe', digest: 'sha256:' + h2 }, map), h2);
  assert.equal(extractExpectedSha256({ name: 'Deck-Setup-1.3.10-x64.exe' }, map), h1);
});

test('createGithubUpdater downloads, verifies SHA-256, and rejects tampered payloads', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-test-'));
  const payload = Buffer.from('MZ-fake-nsis-installer-payload-1234567890');
  const goodSha = crypto.createHash('sha256').update(payload).digest('hex');

  function makeStream(buf) {
    let sent = false;
    return {
      getReader() {
        return {
          async read() {
            if (sent) return { done: true, value: undefined };
            sent = true;
            return { done: false, value: new Uint8Array(buf) };
          }
        };
      }
    };
  }

  try {
    const events = [];
    const updater = createGithubUpdater({
      getCurrentVersion: () => '1.3.9',
      torrentEdition: false,
      arch: 'x64',
      tempRoot: tmpDir,
      onStatus: (e) => events.push(e),
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return {
            ok: true,
            json: async () => ({
              tag_name: 'v1.3.10',
              assets: [
                {
                  name: 'Deck-Setup-1.3.10-x64.exe',
                  size: payload.length,
                  browser_download_url: 'https://example.test/Deck-Setup-1.3.10-x64.exe',
                  digest: 'sha256:' + goodSha
                }
              ]
            })
          };
        }
        return {
          ok: true,
          headers: { get: (k) => k.toLowerCase() === 'content-length' ? String(payload.length) : null },
          body: makeStream(payload)
        };
      }
    });

    const chk = await updater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    assert.equal(chk.hasUpdate, true);
    assert.equal(chk.version, '1.3.10');
    const dl = await updater.downloadPendingUpdate();
    assert.equal(fs.existsSync(dl.filePath), true);
    assert.deepEqual(fs.readFileSync(dl.filePath), payload);
    assert.ok(events.some(e => e.state === 'available'));
    assert.ok(events.some(e => e.state === 'downloaded'));

    // Tampered payload must fail closed and delete partial file
    const badUpdater = createGithubUpdater({
      getCurrentVersion: () => '1.3.9',
      torrentEdition: false,
      arch: 'x64',
      tempRoot: path.join(tmpDir, 'bad'),
      fetchImpl: async (url) => {
        if (url.endsWith('/releases/latest')) {
          return {
            ok: true,
            json: async () => ({
              tag_name: 'v1.3.10',
              assets: [{
                name: 'Deck-Setup-1.3.10-x64.exe',
                size: payload.length,
                browser_download_url: 'https://example.test/tampered.exe',
                digest: 'sha256:' + 'f'.repeat(64)
              }]
            })
          };
        }
        return {
          ok: true,
          headers: { get: () => String(payload.length) },
          body: makeStream(payload)
        };
      }
    });
    await badUpdater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    await assert.rejects(() => badUpdater.downloadPendingUpdate(), /SHA-256 mismatch/);
    assert.equal(fs.existsSync(path.join(tmpDir, 'bad', 'Deck-Setup-1.3.10-x64.exe')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a repeat check keeps the installer already downloaded for the same version', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-keep-'));
  const payload = Buffer.from('MZ-repeat-check-payload');
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  let assetFetches = 0;
  const releaseJson = {
    tag_name: 'v1.3.10',
    assets: [{
      name: 'Deck-Setup-1.3.10-x64.exe',
      size: payload.length,
      browser_download_url: 'https://example.test/Deck-Setup-1.3.10-x64.exe',
      digest: 'sha256:' + sha
    }]
  };
  const updater = createGithubUpdater({
    getCurrentVersion: () => '1.3.9',
    arch: 'x64',
    tempRoot: tmpDir,
    fetchImpl: async (url) => {
      if (url.endsWith('/releases/latest')) return { ok: true, json: async () => releaseJson };
      assetFetches++;
      let sent = false;
      return {
        ok: true,
        headers: { get: (k) => k.toLowerCase() === 'content-length' ? String(payload.length) : null },
        body: {
          getReader: () => ({
            async read() {
              if (sent) return { done: true, value: undefined };
              sent = true;
              return { done: false, value: new Uint8Array(payload) };
            }
          })
        }
      };
    }
  });

  try {
    await updater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    const dl = await updater.downloadPendingUpdate();
    assert.equal(assetFetches, 1);

    // A later check (boot check, user click) must not discard the ready file.
    await updater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    assert.equal(updater.getPendingUpdate().filePath, dl.filePath);
    assert.equal(assetFetches, 1, 'no second download for the same version');
    const again = await updater.downloadPendingUpdate();
    assert.equal(again.filePath, dl.filePath);
    assert.equal(fs.existsSync(dl.filePath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a second check during an active download still yields a ready installer', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-race-'));
  const payload = Buffer.from('MZ-double-click-payload');
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  let releaseGate;
  const gate = new Promise((resolve) => { releaseGate = resolve; });
  const releaseJson = {
    tag_name: 'v1.3.10',
    assets: [{
      name: 'Deck-Setup-1.3.10-x64.exe',
      size: payload.length,
      browser_download_url: 'https://example.test/Deck-Setup-1.3.10-x64.exe',
      digest: 'sha256:' + sha
    }]
  };
  const updater = createGithubUpdater({
    getCurrentVersion: () => '1.3.9',
    arch: 'x64',
    tempRoot: tmpDir,
    fetchImpl: async (url) => {
      if (url.endsWith('/releases/latest')) return { ok: true, json: async () => releaseJson };
      await gate;
      let sent = false;
      return {
        ok: true,
        headers: { get: () => String(payload.length) },
        body: {
          getReader: () => ({
            async read() {
              if (sent) return { done: true, value: undefined };
              sent = true;
              return { done: false, value: new Uint8Array(payload) };
            }
          })
        }
      };
    }
  });

  try {
    await updater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    const first = updater.downloadPendingUpdate();
    await new Promise((r) => setImmediate(r));

    // The second click re-checks while the first download is still streaming.
    await updater.checkForUpdate({ owner: 'Anshc22', repo: 'deck-player' });
    const second = updater.downloadPendingUpdate();
    releaseGate();

    const [a, b] = await Promise.all([first, second]);
    for (const done of [a, b]) assert.equal(fs.existsSync(done.filePath), true);
    const pending = updater.getPendingUpdate();
    assert.equal(pending.filePath, a.filePath, 'pending record points at the downloaded file');
    assert.equal(fs.existsSync(pending.filePath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveInstallerFile adopts an on-disk installer and rejects a missing one', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-resolve-'));
  try {
    const name = 'Deck-Setup-1.3.10-x64.exe';
    const file = path.join(tmpDir, name);
    fs.writeFileSync(file, 'MZ');
    // Recorded path lost (app restart, later check): the same asset on disk wins.
    assert.equal(resolveInstallerFile({ filePath: '', assetName: name }, tmpDir), file);
    assert.equal(resolveInstallerFile({ assetName: name }, tmpDir), file);
    assert.equal(resolveInstallerFile({ filePath: file, assetName: name }, tmpDir), file);
    fs.unlinkSync(file);
    assert.equal(resolveInstallerFile({ assetName: name }, tmpDir), '');
    assert.equal(resolveInstallerFile(null, tmpDir), '');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildSilentInstallCommand waits for exit, runs silent /S /D=, cleans temp installer, and relaunches', () => {
  const cmd = buildSilentInstallCommand({
    pid: 4321,
    installerPath: 'C:\\Temp\\Deck-Setup-1.3.10-x64.exe',
    installDir: 'F:\\Software\\Deck App',
    execPath: 'F:\\Software\\Deck App\\Deck-Standard-x64.exe'
  });
  assert.match(cmd, /Wait-Process -Id 4321/);
  assert.match(cmd, /\$targetExe = 'F:\\Software\\Deck App\\Deck-Standard-x64\.exe'/);
  assert.match(cmd, /Stop-Process -Force/);
  assert.match(cmd, /\[IO\.File\]::Open\(\$targetExe/);
  assert.match(cmd, /execPath still locked/);
  assert.match(cmd, /-ArgumentList '\/S \/D=F:\\Software\\Deck App' -Wait/);
  assert.doesNotMatch(cmd, /-Verb RunAs/);
  assert.match(cmd, /Remove-Item -LiteralPath 'C:\\Temp\\Deck-Setup-1\.3\.10-x64\.exe'/);
  assert.match(cmd, /Start-Process -FilePath 'explorer\.exe'/);

  const elevCmd = buildSilentInstallCommand({
    pid: 4321,
    installerPath: 'C:\\Temp\\Deck-Setup-1.3.11-x64.exe',
    installDir: 'C:\\Program Files\\Deck',
    execPath: 'C:\\Program Files\\Deck\\Deck-Standard-x64.exe',
    needsElevation: true,
    logPath: 'C:\\Temp\\last-update.log'
  });
  assert.match(elevCmd, /-ArgumentList '\/allusers \/S \/D=C:\\Program Files\\Deck' -Verb RunAs -Wait/);
  assert.match(elevCmd, /last-update\.log/);
  assert.match(elevCmd, /Stop-Process -Force/);
  assert.doesNotMatch(elevCmd, /\[IO\.File\]::Open\(\$targetExe/, 'elevated installs must not run unelevated ReadWrite lock probe on Program Files');
});

// ——— Newer release published while an older update is pending ———
function makeReleaseSet(versions, currentVersion) {
  const payloads = {};
  for (const v of versions) {
    const buf = Buffer.from('MZ-payload-' + v + '-'.repeat(64));
    payloads[v] = { buf, sha: crypto.createHash('sha256').update(buf).digest('hex') };
  }
  const state = { latest: versions[0], gates: {}, downloads: [] };
  const releaseFor = (v) => ({
    tag_name: 'v' + v,
    assets: [{
      name: 'Deck-Setup-' + v + '-x64.exe',
      size: payloads[v].buf.length,
      browser_download_url: 'https://example.test/Deck-Setup-' + v + '-x64.exe',
      digest: 'sha256:' + payloads[v].sha
    }]
  });
  const fetchImpl = async (url, opts = {}) => {
    if (url.endsWith('/releases/latest')) return { ok: true, json: async () => releaseFor(state.latest) };
    const v = (url.match(/Deck-Setup-([\d.]+)-x64\.exe$/) || [])[1];
    state.downloads.push(v);
    const buf = payloads[v].buf;
    const half = Math.floor(buf.length / 2);
    let step = 0;
    return {
      ok: true,
      headers: { get: () => String(buf.length) },
      body: {
        getReader: () => ({
          async read() {
            if (opts.signal && opts.signal.aborted) throw new Error('aborted');
            if (step === 0) { step = 1; return { done: false, value: new Uint8Array(buf.subarray(0, half)) }; }
            if (step === 1) {
              if (state.gates[v]) await state.gates[v];
              if (opts.signal && opts.signal.aborted) throw new Error('aborted');
              step = 2;
              return { done: false, value: new Uint8Array(buf.subarray(half)) };
            }
            return { done: true, value: undefined };
          }
        })
      }
    };
  };
  return { state, fetchImpl, payloads, currentVersion };
}

test('a newer release found mid-download replaces the older download and only the newest is reported ready', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-newer-mid-'));
  const set = makeReleaseSet(['1.3.25', '1.3.26'], '1.3.24');
  let openOld;
  set.state.gates['1.3.25'] = new Promise((r) => { openOld = r; });
  const events = [];
  const updater = createGithubUpdater({ getCurrentVersion: () => '1.3.24', arch: 'x64', tempRoot: tmpDir, fetchImpl: set.fetchImpl, onStatus: (e) => events.push(e) });
  const feed = { owner: 'Anshc22', repo: 'deck-player' };
  try {
    await updater.checkForUpdate(feed);
    const first = updater.downloadPendingUpdate();
    await new Promise((r) => setTimeout(r, 20));

    // v1.3.26 is published while v1.3.25 is still streaming.
    set.state.latest = '1.3.26';
    const chk = await updater.checkForUpdate(feed);
    assert.equal(chk.version, '1.3.26');
    assert.equal(chk.supersedes, '1.3.25');
    assert.equal(chk.autoDownload, true, 'user already chose to download, so the newer one downloads automatically');
    openOld();

    const done = await first;
    assert.equal(done.version, '1.3.26', 'the in-flight call resolves with the newest version');
    assert.deepEqual(fs.readFileSync(done.filePath), set.payloads['1.3.26'].buf);
    const ready = events.filter((e) => e.state === 'downloaded').map((e) => e.version);
    assert.deepEqual(ready, ['1.3.26'], 'the older version is never announced as ready');
    assert.equal(fs.existsSync(path.join(tmpDir, 'Deck-Setup-1.3.25-x64.exe')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'Deck-Setup-1.3.25-x64.exe.part')), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('an older update already downloaded is replaced by a newer release and its stale installer is removed', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-newer-ready-'));
  const set = makeReleaseSet(['1.3.25', '1.3.26'], '1.3.24');
  const events = [];
  const updater = createGithubUpdater({ getCurrentVersion: () => '1.3.24', arch: 'x64', tempRoot: tmpDir, fetchImpl: set.fetchImpl, onStatus: (e) => events.push(e) });
  const feed = { owner: 'Anshc22', repo: 'deck-player' };
  try {
    await updater.checkForUpdate(feed);
    const old = await updater.downloadPendingUpdate();
    assert.equal(old.version, '1.3.25');
    assert.equal(fs.existsSync(old.filePath), true);

    set.state.latest = '1.3.26';
    const chk = await updater.checkForUpdate(feed);
    assert.equal(chk.supersedes, '1.3.25');
    assert.equal(chk.autoDownload, true);
    const avail = events.filter((e) => e.state === 'available').pop();
    assert.equal(avail.version, '1.3.26');
    assert.equal(avail.supersedes, '1.3.25');

    const fresh = await updater.downloadPendingUpdate();
    assert.equal(fresh.version, '1.3.26');
    assert.equal(updater.getPendingUpdate().version, '1.3.26');
    assert.equal(fs.existsSync(old.filePath), false, 'stale v1.3.25 installer removed');
    assert.equal(fs.existsSync(fresh.filePath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('install is refused while a newer update is still downloading, instead of installing the older one', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-newer-install-'));
  const set = makeReleaseSet(['1.3.25', '1.3.26'], '1.3.24');
  let quit = 0;
  const updater = createGithubUpdater({ getCurrentVersion: () => '1.3.24', arch: 'x64', tempRoot: tmpDir, fetchImpl: set.fetchImpl, quitApp: () => { quit++; } });
  const feed = { owner: 'Anshc22', repo: 'deck-player' };
  try {
    await updater.checkForUpdate(feed);
    await updater.downloadPendingUpdate();
    set.state.latest = '1.3.26';
    let openNew;
    set.state.gates['1.3.26'] = new Promise((r) => { openNew = r; });
    await updater.checkForUpdate(feed);
    const dl = updater.downloadPendingUpdate();
    await new Promise((r) => setTimeout(r, 20));

    const res = updater.quitAndInstall();
    assert.equal(res.ok, false);
    assert.equal(res.busy, true);
    assert.match(res.error, /1\.3\.26/);
    assert.equal(quit, 0, 'app must not quit to install the stale v1.3.25');
    openNew();
    const done = await dl;
    assert.equal(done.version, '1.3.26');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('a repeat check for the same version does not trigger an automatic re-download', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-upd-same-'));
  const set = makeReleaseSet(['1.3.25'], '1.3.24');
  const updater = createGithubUpdater({ getCurrentVersion: () => '1.3.24', arch: 'x64', tempRoot: tmpDir, fetchImpl: set.fetchImpl });
  const feed = { owner: 'Anshc22', repo: 'deck-player' };
  try {
    const first = await updater.checkForUpdate(feed);
    assert.equal(first.autoDownload, false, 'a plain background check never downloads on its own');
    await updater.downloadPendingUpdate();
    const again = await updater.checkForUpdate(feed);
    assert.equal(again.supersedes, '');
    assert.equal(again.autoDownload, false);
    assert.deepEqual(set.state.downloads, ['1.3.25']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
