'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');
const net = require('net');
const Zip = require('adm-zip');
function create({ root, setConnection, notify, fetcher = (...args) => fetch(...args) }) {
  let processHandle = null, busy = null, starting = null, state = { state: 'idle', message: '' };
  const home = () => path.join(root(), 'torrent-helper');
  function status(next) { if (next) { state = { ...state, ...next }; notify?.(state); } return state; }
  function stop() { if (processHandle) { try { processHandle.kill(); } catch (_) {} processHandle = null; } }
  function start() {
    if (starting) return starting;
    starting = launch().finally(() => { starting = null; });
    return starting;
  }
  async function launch() {
    if (processHandle && processHandle.exitCode === null) return status({ state: 'ready', message: 'Search helper is running.' });
    const dir = home(), exe = path.join(dir, 'current', 'Jackett', 'JackettConsole.exe');
    if (!fs.existsSync(exe)) throw new Error('Set up more sources first.');
    const data = path.join(dir, 'data'); fs.mkdirSync(data, { recursive: true });
    const configFile = path.join(data, 'ServerConfig.json');
    let config = {}; try { config = JSON.parse(fs.readFileSync(configFile)); } catch (_) {}
    const port = await new Promise((resolve, reject) => { const server = net.createServer(); server.once('error', reject); server.listen(0, '127.0.0.1', () => { const port = server.address().port; server.close(() => resolve(port)); }); });
    config = { ...config, Port: port, LocalBindAddress: '127.0.0.1', AllowExternal: false, AllowCORS: false, UpdateDisabled: true, APIKey: config.APIKey || crypto.randomBytes(24).toString('hex') };
    fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
    status({ state: 'starting', message: 'Starting the search helper…' });
    processHandle = cp.spawn(exe, ['--DataFolder', data, '--NoUpdates', '--NoRestart'], { windowsHide: true, stdio: 'ignore', cwd: path.dirname(exe) });
    const child = processHandle;
    let launchError = null; child.once('error', error => { launchError = error; });
    for (let i = 0; i < 80; i++) {
      if (launchError || child.exitCode !== null) { processHandle = null; throw new Error('The search helper could not start. Connect an existing Jackett installation in Connections.'); }
      try {
        const r = await fetcher('http://127.0.0.1:' + port + '/api/v2.0/indexers/all/results/torznab/api?apikey=' + config.APIKey + '&t=indexers&configured=true', { signal: AbortSignal.timeout(1000), redirect: 'error' });
        if (r.ok) { await setConnection({ jackettUrl: 'http://127.0.0.1:' + port, jackettKey: config.APIKey, helperManaged: true }); return status({ state: 'ready', message: 'More sources are ready to add.' }); }
      } catch (_) {}
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    stop(); throw new Error('The search helper took too long to start. Retry, or connect an existing installation.');
  }
  async function latestRelease() {
    const release = await fetcher('https://api.github.com/repos/Jackett/Jackett/releases/latest', { headers: { 'User-Agent': 'Deck-Torrents' }, signal: AbortSignal.timeout(20000) });
    if (!release.ok) throw new Error('Could not check the search helper release. HTTP ' + release.status);
    const meta = await release.json(), asset = meta.assets?.find(a => a.name === 'Jackett.Binaries.Windows.zip');
    if (!asset || !/^sha256:[a-f\d]{64}$/i.test(asset.digest || '') || asset.size > 150 * 1024 * 1024 || !/^https:\/\/github\.com\/Jackett\/Jackett\/releases\/download\//.test(asset.browser_download_url)) throw new Error('No verifiable Windows helper release is available.');
    return { meta, asset, version: String(meta.tag_name || '').slice(0, 40) };
  }
  // Downloads, verifies and unpacks a release into a fresh stage folder.
  async function stageRelease({ asset }) {
    const dir = home();
    const response = await fetcher(asset.browser_download_url, { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error('Could not download the search helper. HTTP ' + response.status);
    const chunks = []; let received = 0;
    for await (const chunk of response.body) { received += chunk.length; if (received > asset.size + 1024) throw new Error('The search helper download exceeded its expected size.'); chunks.push(Buffer.from(chunk)); }
    const zipBytes = Buffer.concat(chunks);
    if (zipBytes.length !== asset.size || crypto.createHash('sha256').update(zipBytes).digest('hex') !== asset.digest.slice(7)) throw new Error('Search helper verification failed. Retry the download.');
    status({ state: 'installing', message: 'Preparing additional sources…' });
    const zip = new Zip(zipBytes), entries = zip.getEntries(); let expanded = 0;
    if (entries.length > 10000) throw new Error('Unexpected search helper archive.');
    const stage = fs.mkdtempSync(path.join(dir, 'stage-'));
    try {
      for (const entry of entries) {
        const name = entry.entryName.replace(/\\/g, '/'); const dest = path.resolve(stage, name);
        if (!dest.startsWith(stage + path.sep) || name.includes('\0') || (entry.header.attr >>> 16 & 0xf000) === 0xa000 || (expanded += Number(entry.header.size) || 0) > 600 * 1024 * 1024) throw new Error('Unsafe search helper archive entry.');
      }
      zip.extractAllTo(stage, false);
      if (!fs.existsSync(path.join(stage, 'Jackett', 'JackettConsole.exe'))) throw new Error('The helper executable is missing.');
    } catch (error) { fs.rmSync(stage, { recursive: true, force: true }); throw error; }
    return stage;
  }
  function installed() { try { return JSON.parse(fs.readFileSync(path.join(home(), 'version.json'), 'utf8')).version || ''; } catch (_) { return ''; } }
  async function install() {
    const dir = home(), current = path.join(dir, 'current'); fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(path.join(current, 'Jackett', 'JackettConsole.exe'))) return start();
    status({ state: 'downloading', message: 'Downloading the official Windows search helper…' });
    const release = await latestRelease(), stage = await stageRelease(release);
    try {
      // An interrupted or quarantined earlier install can leave a folder without the executable.
      fs.rmSync(current, { recursive: true, force: true });
      fs.renameSync(stage, current);
    } catch (error) { fs.rmSync(stage, { recursive: true, force: true }); throw error; }
    fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify({ version: release.version, sha256: release.asset.digest.slice(7) }));
    return start();
  }
  // Release checks are cached so opening the window doesn't hit GitHub each time.
  let lastCheck = null;
  async function check(force = false) {
    const version = installed();
    if (!fs.existsSync(path.join(home(), 'current', 'Jackett', 'JackettConsole.exe'))) return { installed: false };
    if (!force && lastCheck && Date.now() - lastCheck.at < 6 * 3600000) return { ...lastCheck.result, installedVersion: version, updateAvailable: !!lastCheck.result.latest && lastCheck.result.latest !== version };
    const { version: latest } = await latestRelease();
    const result = { installed: true, latest, checkedAt: Date.now() };
    lastCheck = { at: Date.now(), result };
    return { ...result, installedVersion: version, updateAvailable: !!latest && latest !== version };
  }
  // Swap in the newest release, keeping data/ (indexers, API key). Rolls back on failure.
  async function upgrade() {
    const dir = home(), current = path.join(dir, 'current');
    status({ state: 'downloading', message: 'Downloading the latest search helper…' });
    const release = await latestRelease();
    if (release.version && release.version === installed() && fs.existsSync(path.join(current, 'Jackett', 'JackettConsole.exe'))) { await start(); return { upgraded: false, version: release.version }; }
    const stage = await stageRelease(release), old = path.join(dir, 'previous-' + Date.now());
    const versionFile = path.join(dir, 'version.json');
    let previousVersion = null; try { previousVersion = fs.readFileSync(versionFile); } catch (_) {}
    stop(); await new Promise(resolve => setTimeout(resolve, 800));
    try {
      if (fs.existsSync(current)) fs.renameSync(current, old);
      fs.renameSync(stage, current);
    } catch (error) {
      fs.rmSync(stage, { recursive: true, force: true });
      if (!fs.existsSync(current) && fs.existsSync(old)) fs.renameSync(old, current);
      await start().catch(() => {});
      throw new Error('The helper could not be replaced (it may still be running). ' + error.message);
    }
    fs.writeFileSync(versionFile, JSON.stringify({ version: release.version, sha256: release.asset.digest.slice(7) }));
    try { await start(); } catch (error) {
      // The new build would not start: restore the previous one (and its version record).
      stop(); fs.rmSync(current, { recursive: true, force: true }); if (fs.existsSync(old)) fs.renameSync(old, current);
      try { if (previousVersion) fs.writeFileSync(versionFile, previousVersion); else fs.rmSync(versionFile, { force: true }); } catch (_) {}
      lastCheck = null;
      await start().catch(() => {}); throw new Error('The new helper did not start, so the previous version was restored. ' + error.message);
    }
    fs.rmSync(old, { recursive: true, force: true }); lastCheck = null;
    return { upgraded: true, version: release.version };
  }
  function exclusive(task) {
    if (busy) return busy;
    busy = task().catch(error => { status({ state: 'error', message: error.message }); throw error; }).finally(() => { busy = null; });
    return busy;
  }
  const setup = () => exclusive(install);
  return { setup, start, stop, status, check, upgrade: () => exclusive(upgrade), installed };
}
module.exports = { create };
