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
  buildSilentInstallCommand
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

test('buildSilentInstallCommand waits for exit, runs silent /S /D=, cleans temp installer, and relaunches', () => {
  const cmd = buildSilentInstallCommand({
    pid: 4321,
    installerPath: 'C:\\Temp\\Deck-Setup-1.3.10-x64.exe',
    installDir: 'F:\\Software\\Deck App',
    execPath: 'F:\\Software\\Deck App\\Deck-Standard-x64.exe'
  });
  assert.match(cmd, /Wait-Process -Id 4321/);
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
});
