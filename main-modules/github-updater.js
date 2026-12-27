'use strict';

// Lightweight, SHA-256-verified in-app updater backed directly by GitHub Releases.
// Works on unsigned Windows builds and supports both editions (Standard / Torrents)
// and both architectures (x64 / arm64) without colliding on latest.yml.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const OWNER_REPO_RE = /^[A-Za-z0-9_.-]+$/;
const SHA256_RE = /^[0-9a-f]{64}$/i;

function parseVersion(v) {
  const clean = String(v || '').trim().replace(/^v/i, '');
  const [core, pre = ''] = clean.split('-', 2);
  const parts = core.split('.').map(n => parseInt(n, 10));
  if (parts.length < 2 || parts.some(n => !Number.isFinite(n))) return null;
  while (parts.length < 3) parts.push(0);
  return { major: parts[0], minor: parts[1], patch: parts[2], pre };
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre, undefined, { numeric: true });
}

function expectedAssetName(version, { torrentEdition = false, arch = process.arch } = {}) {
  const v = String(version || '').trim().replace(/^v/i, '');
  const a = arch === 'arm64' ? 'arm64' : 'x64';
  return torrentEdition
    ? `Deck-Torrents-Setup-${v}-${a}.exe`
    : `Deck-Setup-${v}-${a}.exe`;
}

function parseSha256Sums(text) {
  const map = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
    if (m) map.set(m[2].trim(), m[1].toLowerCase());
  }
  return map;
}

function extractExpectedSha256(asset, sumsMap) {
  if (asset && typeof asset.digest === 'string') {
    const m = asset.digest.trim().match(/^sha256:([0-9a-f]{64})$/i);
    if (m) return m[1].toLowerCase();
  }
  if (asset && asset.name && sumsMap && sumsMap.has(asset.name)) {
    const h = sumsMap.get(asset.name);
    if (SHA256_RE.test(h)) return h.toLowerCase();
  }
  return '';
}

function isDirWritable(dir) {
  try {
    const probe = path.join(dir, '.deck-upd-probe-' + process.pid);
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch (_) {
    return false;
  }
}

// Where the installer for a pending update actually is: the recorded path, or
// the same asset name inside the download folder (survives an app restart or a
// later check that replaced the in-memory record). Returns '' when neither
// exists.
function resolveInstallerFile(info, tempRoot) {
  if (!info) return '';
  try {
    if (info.filePath && fs.existsSync(info.filePath)) return info.filePath;
    if (info.assetName) {
      const onDisk = path.join(tempRoot, info.assetName);
      if (fs.existsSync(onDisk)) return onDisk;
    }
  } catch (_) {}
  return '';
}

function buildSilentInstallCommand({ pid, installerPath, installDir, execPath, needsElevation = false, logPath = '' }) {
  const esc = (s) => String(s).replace(/'/g, "''");
  // NSIS requires /D=<dir> to be the final unquoted token on the command line.
  // Per-machine installs (e.g. C:\Program Files\Deck) need /allusers + -Verb RunAs.
  const argLine = (needsElevation ? '/allusers ' : '') + `/S /D=${installDir}`;
  const verb = needsElevation ? ' -Verb RunAs' : '';
  const logLine = logPath
    ? `"[$(Get-Date -Format o)] exit=$exitCode elevated=${needsElevation} dir=${esc(installDir)} err=$errMsg" | Out-File -FilePath '${esc(logPath)}' -Encoding utf8 -Append`
    : '';
  // Wait for the main PID plus any lingering Electron child processes (GPU/media/renderer)
  // that share execPath before invoking NSIS /S so a partial overwrite can never leave
  // an old EXE paired with a new app.asar (ASAR integrity crash).
  // For user-writable installs (needsElevation=false), also verify an exclusive ReadWrite
  // file lock on execPath. For per-machine installs (needsElevation=true, e.g. Program Files),
  // skip the unelevated ReadWrite probe because BUILTIN\Users only has RX there and
  // [IO.File]::Open(..., ReadWrite) always throws UnauthorizedAccessException even when unlocked.
  const execEsc = esc(execPath);
  const waitChildren = [
    `$targetExe = '${execEsc}'`,
    '$deadline = (Get-Date).AddSeconds(10)',
    'while ((Get-Date) -lt $deadline) { $alive = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq $targetExe } catch { $false } }); if ($alive.Count -eq 0) { break }; Start-Sleep -Milliseconds 300 }',
    '$alive = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq $targetExe } catch { $false } }); if ($alive.Count -gt 0) { $alive | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500 }'
  ].join('; ');
  const lockCheck = needsElevation
    ? '$locked = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { try { $_.Path -eq $targetExe } catch { $false } }).Count -gt 0'
    : [
        '$locked = $false',
        'if (Test-Path -LiteralPath $targetExe) { $locked = $true; for ($i = 0; $i -lt 5; $i++) { try { $fs = [IO.File]::Open($targetExe, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None); $fs.Close(); $locked = $false; break } catch { Start-Sleep -Milliseconds 500 } } }'
      ].join('; ');
  return [
    `Wait-Process -Id ${Number(pid) || 0} -Timeout 20 -ErrorAction SilentlyContinue`,
    'Start-Sleep -Milliseconds 600',
    waitChildren,
    lockCheck,
    `$exitCode = -1; $errMsg = ''; if ($locked) { $errMsg = 'execPath still locked after waiting for processes' } else { try { $p = Start-Process -FilePath '${esc(installerPath)}' -ArgumentList '${esc(argLine)}'${verb} -Wait -PassThru -ErrorAction Stop; if ($p) { $exitCode = $p.ExitCode } } catch { $errMsg = $_.Exception.Message } }`,
    logLine,
    `Remove-Item -LiteralPath '${esc(installerPath)}' -Force -ErrorAction SilentlyContinue`,
    `if ($exitCode -eq 0 -and (Test-Path -LiteralPath '${execEsc}')) { Start-Process -FilePath 'explorer.exe' -ArgumentList '"${execEsc}"' }`
  ].filter(Boolean).join('; ');
}

function createGithubUpdater(opts = {}) {
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const getCurrentVersion = opts.getCurrentVersion || (() => '0.0.0');
  const isTorrentEdition = !!opts.torrentEdition;
  const arch = opts.arch || process.arch;
  const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : () => {};
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const tempRoot = opts.tempRoot || path.join(os.tmpdir(), 'deck-updates');
  const getExecPath = opts.getExecPath || (() => process.execPath);
  const quitApp = opts.quitApp || (() => {});

  let pendingUpdate = null; // { version, assetName, downloadUrl, sha256, filePath }
  let activeDownload = null;
  let activeInfo = null;   // the record the in-flight download is filling
  let activeCtrl = null;   // aborts that download when a newer release supersedes it
  let userWantsUpdate = false; // the user already chose to download an update

  // Remove installers (and partial downloads) for any version other than `keep`.
  function purgeStaleInstallers(keep) {
    try {
      if (!fs.existsSync(tempRoot)) return;
      for (const name of fs.readdirSync(tempRoot)) {
        if (!/^Deck-(?:Torrents-)?Setup-.+\.exe(?:\.part)?$/i.test(name)) continue;
        if (keep && (name === keep.assetName || name === keep.assetName + '.part')) continue;
        try { fs.unlinkSync(path.join(tempRoot, name)); } catch (_) {}
      }
    } catch (_) {}
  }

  function emit(payload) {
    try { onStatus(payload); } catch (_) {}
  }

  async function fetchJson(url) {
    const ctrl = new AbortController();
    const to = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 15000);
    try {
      const res = await fetchImpl(url, {
        headers: {
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'Deck-Updater/' + getCurrentVersion()
        },
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(to);
    }
  }

  async function checkForUpdate(feed, { allowPrerelease = false } = {}) {
    if (!feed || !OWNER_REPO_RE.test(feed.owner || '') || !OWNER_REPO_RE.test(feed.repo || '')) {
      throw new Error('Invalid update repository');
    }
    const base = `https://api.github.com/repos/${feed.owner}/${feed.repo}`;
    let release = null;
    if (allowPrerelease) {
      const list = await fetchJson(`${base}/releases?per_page=10`);
      release = Array.isArray(list) ? list.find(r => r && !r.draft) : null;
    } else {
      release = await fetchJson(`${base}/releases/latest`);
    }
    if (!release || !release.tag_name) throw new Error('No published release found');

    const latestVersion = String(release.tag_name).replace(/^v/i, '');
    const currentVersion = String(getCurrentVersion()).replace(/^v/i, '');
    const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
    if (!hasUpdate) {
      return { hasUpdate: false, version: currentVersion, latestVersion };
    }

    const wantName = expectedAssetName(latestVersion, { torrentEdition: isTorrentEdition, arch });
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const asset = assets.find(a => a && a.name === wantName);
    if (!asset || !asset.browser_download_url) {
      throw new Error(`Release v${latestVersion} is missing ${wantName}`);
    }

    let sumsMap = null;
    let sha256 = extractExpectedSha256(asset, null);
    if (!sha256) {
      const sumsAsset = assets.find(a => a && a.name === 'SHA256SUMS.txt' && a.browser_download_url);
      if (sumsAsset) {
        const sr = await fetchImpl(sumsAsset.browser_download_url, {
          headers: { 'User-Agent': 'Deck-Updater/' + currentVersion },
          signal: AbortSignal.timeout(25000)
        });
        if (sr.ok) sumsMap = parseSha256Sums(await sr.text());
      }
      sha256 = extractExpectedSha256(asset, sumsMap);
    }
    if (!SHA256_RE.test(sha256)) {
      throw new Error(`Release v${latestVersion} has no verified SHA-256 checksum for ${wantName}`);
    }

    // A newer release than the one already pending (downloading or downloaded)
    // supersedes it: stop the older download so the newest one is fetched.
    const prev = pendingUpdate;
    const supersedes = prev && prev.version !== latestVersion && compareVersions(latestVersion, prev.version) > 0
      ? prev.version
      : '';
    if (supersedes && activeInfo && activeInfo !== null && activeInfo.version !== latestVersion && activeCtrl) {
      log('info', 'updater', `v${latestVersion} supersedes in-flight v${activeInfo.version} download`);
      try { activeCtrl.abort(); } catch (_) {}
    }

    pendingUpdate = pendingUpdate && pendingUpdate.version === latestVersion && pendingUpdate.assetName === wantName
      ? Object.assign(pendingUpdate, {
          downloadUrl: asset.browser_download_url,
          size: Number(asset.size) || 0,
          sha256
        })
      : {
          version: latestVersion,
          assetName: wantName,
          downloadUrl: asset.browser_download_url,
          size: Number(asset.size) || 0,
          sha256,
          filePath: ''
        };
    const autoDownload = !!(supersedes && userWantsUpdate);
    emit(supersedes
      ? { state: 'available', version: latestVersion, assetName: wantName, supersedes }
      : { state: 'available', version: latestVersion, assetName: wantName });
    log('info', 'updater', `update available: v${latestVersion} (${wantName})` + (supersedes ? ` — replaces v${supersedes}` : ''));
    return { hasUpdate: true, version: latestVersion, assetName: wantName, sha256, supersedes, autoDownload };
  }

  // Downloads the newest pending update. If a newer release supersedes the one
  // being downloaded, the older download is aborted and this keeps going until
  // the file on disk matches the latest pending version.
  async function downloadPendingUpdate() {
    if (!pendingUpdate) throw new Error('No update checked');
    userWantsUpdate = true;
    if (pendingUpdate.filePath && fs.existsSync(pendingUpdate.filePath)) {
      emit({ state: 'downloaded', version: pendingUpdate.version, filePath: pendingUpdate.filePath });
      return pendingUpdate;
    }
    for (let guard = 0; guard < 6; guard++) {
      const target = pendingUpdate;
      if (target.filePath && fs.existsSync(target.filePath)) return target;
      if (activeDownload) {
        const waited = activeInfo;
        let done = null;
        try { done = await activeDownload; }
        catch (e) { if (pendingUpdate === waited) throw e; continue; }
        // A second check while the first download is in flight must not leave the
        // current pendingUpdate without the file the shared download produced.
        if (pendingUpdate === waited) {
          if (done && done.filePath && !pendingUpdate.filePath) pendingUpdate.filePath = done.filePath;
          return pendingUpdate;
        }
        continue;
      }
      try {
        await runDownload(target);
      } catch (e) {
        if (pendingUpdate !== target) continue; // superseded mid-download
        throw e;
      }
      if (pendingUpdate !== target) continue;  // superseded right as it finished
      purgeStaleInstallers(target);
      emit({ state: 'downloaded', version: target.version, filePath: target.filePath });
      log('info', 'updater', `update verified & ready: v${target.version}`);
      return target;
    }
    throw new Error('Update kept changing while downloading — try again.');
  }

  function runDownload(info) {
    const ctrl = new AbortController();
    activeInfo = info;
    activeCtrl = ctrl;
    activeDownload = (async () => {
      fs.mkdirSync(tempRoot, { recursive: true });
      const destPath = path.join(tempRoot, info.assetName);
      const partPath = destPath + '.part';
      try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}

      const headTimer = setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, 30000);
      let res;
      try {
        res = await fetchImpl(info.downloadUrl, {
          headers: { 'User-Agent': 'Deck-Updater/' + getCurrentVersion() },
          signal: ctrl.signal
        });
      } finally {
        clearTimeout(headTimer);
      }
      if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);

      const total = Number(res.headers.get('content-length')) || info.size || 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(partPath);
      let streamErr = null;
      out.on('error', (err) => { streamErr = err; });
      let transferred = 0;
      let lastPct = -1;

      try {
        const reader = res.body.getReader();
        while (true) {
          if (streamErr) throw streamErr;
          if (ctrl.signal.aborted) throw new Error(`Update v${info.version} superseded by a newer release`);
          let readTimer;
          const { done, value } = await Promise.race([
            reader.read(),
            new Promise((_, reject) => {
              readTimer = setTimeout(() => {
                try { ctrl.abort(); } catch (_) {}
                try { reader.cancel().catch(() => {}); } catch (_) {}
                reject(new Error('Update download timed out'));
              }, 30000);
            })
          ]).finally(() => clearTimeout(readTimer));
          if (done) break;
          if (streamErr) throw streamErr;
          if (ctrl.signal.aborted) throw new Error(`Update v${info.version} superseded by a newer release`);
          const chunk = Buffer.from(value);
          hash.update(chunk);
          if (!out.write(chunk)) {
            await new Promise((resolve, reject) => {
              if (streamErr) return reject(streamErr);
              const onDrain = () => { out.off('error', onErr); resolve(); };
              const onErr = (err) => { out.off('drain', onDrain); reject(err); };
              out.once('drain', onDrain);
              out.once('error', onErr);
            });
          }
          transferred += chunk.length;
          const pct = total > 0 ? Math.min(99, Math.floor((transferred / total) * 100)) : 0;
          if (pct !== lastPct && (pct % 5 === 0 || pct === 99) && pendingUpdate === info) {
            lastPct = pct;
            emit({ state: 'downloading', version: info.version, percent: pct, transferred, total });
          }
        }
        if (streamErr) throw streamErr;
        await new Promise((resolve, reject) => {
          out.once('error', reject);
          out.end(resolve);
        });
      } catch (e) {
        try { out.destroy(); } catch (_) {}
        try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
        throw e;
      }

      const actualSha = hash.digest('hex').toLowerCase();
      if (actualSha !== info.sha256) {
        try { fs.unlinkSync(partPath); } catch (_) {}
        throw new Error(`SHA-256 mismatch for ${info.assetName} (expected ${info.sha256.slice(0, 12)}…, got ${actualSha.slice(0, 12)}…)`);
      }

      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
      fs.renameSync(partPath, destPath);
      info.filePath = destPath;
      log('info', 'updater', `downloaded v${info.version} (${actualSha.slice(0, 12)}…)`);
      return info;
    })().finally(() => {
      if (activeCtrl === ctrl) { activeDownload = null; activeInfo = null; activeCtrl = null; }
    });

    return activeDownload;
  }

  function quitAndInstall() {
    // Never install an older installer while the newest one is still arriving.
    if (activeDownload && activeInfo) {
      return { ok: false, busy: true, error: `Newer update v${activeInfo.version} is still downloading — it will be ready to install shortly.` };
    }
    // A download that finished before a later check replaced the in-memory
    // record is still usable: adopt the file already on disk before failing.
    const resolved = resolveInstallerFile(pendingUpdate, tempRoot);
    if (resolved && pendingUpdate) pendingUpdate.filePath = resolved;
    if (!resolved) {
      return { ok: false, retry: true, error: 'Installer is no longer on disk — checking for it again.' };
    }
    const installerPath = resolved;
    const execPath = getExecPath();
    const installDir = path.dirname(execPath);
    const needsElevation = !isDirWritable(installDir);
    const logPath = path.join(tempRoot, 'last-update.log');
    const psCmd = buildSilentInstallCommand({
      pid: process.pid,
      installerPath,
      installDir,
      execPath,
      needsElevation,
      logPath
    });
    const psExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const cmdExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
    // Node's detached:true passes DETACHED_PROCESS (no console), which causes Windows
    // PowerShell 5.1 to abort immediately after Event 40961 before running any command.
    // Launching synchronously via `cmd.exe /d /c start "" /min powershell.exe -EncodedCommand`
    // starts PowerShell in its own detached hidden session before app.quit() fires.
    const b64 = Buffer.from(psCmd, 'utf16le').toString('base64');
    const res = spawnSync(
      fs.existsSync(cmdExe) ? cmdExe : 'cmd.exe',
      ['/d', '/c', 'start', '""', '/min', fs.existsSync(psExe) ? psExe : 'powershell.exe', '-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', b64],
      { stdio: 'ignore', windowsHide: true, timeout: 5000 }
    );
    if (res.error || res.status !== 0) {
      return { ok: false, error: (res.error && res.error.message) || ('Updater launcher exited ' + res.status) };
    }
    quitApp();
    return { ok: true };
  }

  return {
    checkForUpdate,
    downloadPendingUpdate,
    quitAndInstall,
    getPendingUpdate: () => pendingUpdate
  };
}

module.exports = {
  createGithubUpdater,
  compareVersions,
  expectedAssetName,
  parseSha256Sums,
  extractExpectedSha256,
  buildSilentInstallCommand,
  resolveInstallerFile
};
