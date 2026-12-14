'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { build, Platform, Arch } = require('electron-builder');
const ROOT = path.resolve(__dirname, '..');
const base = require('../package.json').build;
// EXE-only updates still require the full matching Electron runtime. This
// mode builds those app directories without producing installers/metadata.
const UNPACKED = process.argv.includes('--unpacked');
const ZIP = process.argv.includes('--zip');
const IN_PLACE = process.argv.includes('--in-place');
const option = name => process.argv.find(arg => arg.startsWith('--' + name + '='))?.split('=')[1];
const ARCH = option('arch') || 'x64';
const selectedEdition = option('edition');
if (!['x64', 'arm64'].includes(ARCH)) throw new Error('Unsupported Windows architecture');
if (selectedEdition && !['standard', 'torrents'].includes(selectedEdition)) throw new Error('Unsupported edition');
const editions = selectedEdition ? [selectedEdition] : ['standard', 'torrents'];
const releaseName = edition => ARCH === 'arm64'
  ? (edition === 'standard' ? 'standard-arm64' : 'arm64')
  : edition;
// Safe-by-default: build into an isolated stage under dist/.staging/ unless
// DECK_BUILD_OUTPUT is set or --in-place is explicitly passed. This prevents
// cleanEdition() from deleting unlocked files inside a running canonical runtime.
const CANONICAL_DIST = path.resolve(ROOT, 'dist');
const defaultStageRel = () => {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return path.join('dist', '.staging', 'build-' + stamp);
};
const DIST = path.resolve(ROOT, (process.env && process.env.DECK_BUILD_OUTPUT) || (IN_PLACE ? 'dist' : defaultStageRel()));
if (!DIST.startsWith(ROOT + path.sep)) throw new Error('Build output must stay inside the workspace');
const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function carryUnpackedResources(edition, publishCfg) {
  if (!UNPACKED || DIST === CANONICAL_DIST) return;
  const sub = ARCH === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked';
  const srcRes = path.join(CANONICAL_DIST, releaseName(edition), sub, 'resources');
  const dstRes = path.join(DIST, releaseName(edition), sub, 'resources');
  if (!fs.existsSync(dstRes)) return;
  // Generate app-update.yml from package.json publish config rather than carrying
  // a stale placeholder feed (e.g. owner: YOUR_GITHUB_USER) from older runtimes.
  if (publishCfg && publishCfg.owner && publishCfg.repo) {
    const lines = [
      `provider: ${publishCfg.provider || 'github'}`,
      `owner: ${publishCfg.owner}`,
      `repo: ${publishCfg.repo}`,
      ...(publishCfg.channel ? [`channel: ${publishCfg.channel}`] : []),
      `updaterCacheDirName: ${edition === 'torrents' ? 'deck-torrents-updater' : 'deck-player-updater'}`
    ];
    fs.writeFileSync(path.join(dstRes, 'app-update.yml'), lines.join('\n') + '\n', 'utf8');
  }
  if (!fs.existsSync(srcRes)) return;
  for (const name of ['elevate.exe']) {
    const src = path.join(srcRes, name);
    const dst = path.join(dstRes, name);
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, dst);
    if (sha256File(src) !== sha256File(dst)) {
      throw new Error(`Hash mismatch while carrying ${releaseName(edition)}/resources/${name}`);
    }
  }
}
function render(edition, ship) {
  cp.execFileSync(process.execPath, [path.join(__dirname, 'build-renderer.js'), '--edition=' + edition], { cwd: ROOT, stdio: 'inherit' });
  // The packaged app serves deck.min.js; it must match this edition's deck.js.
  if (ship) cp.execFileSync(process.execPath, [path.join(__dirname, 'minify-renderer.js')], { cwd: ROOT, stdio: 'inherit' });
}
// Snapshot the tree renderer before building so the finally block can put
// back exactly what was there (audit #8): previously it always re-rendered
// Torrents, silently flipping the dev tree's edition after every build.
function snapshotRenderer() {
  try {
    const dir = path.join(ROOT, 'renderer');
    const snap = {};
    for (const n of ['index.html', 'deck.js', 'deck.min.js', path.join('src', '.last-build.sha256')]) {
      const f = path.join(dir, n);
      snap[n] = fs.existsSync(f) ? fs.readFileSync(f) : null;
    }
    return snap;
  } catch (_) { return null; }
}
function restoreRenderer(snap) {
  if (!snap) throw new Error('no renderer snapshot');
  const dir = path.join(ROOT, 'renderer');
  for (const n of Object.keys(snap)) {
    const f = path.join(dir, n);
    if (snap[n] === null) { try { fs.rmSync(f, { force: true }); } catch (_) {} }
    else fs.writeFileSync(f, snap[n]);
  }
}
const rendererSnap = snapshotRenderer();
function cleanEdition(edition) {
  const target = path.resolve(DIST, releaseName(edition));
  if (!['standard', 'torrents'].includes(edition) || path.dirname(target) !== DIST || !target.startsWith(ROOT + path.sep)) throw new Error('Invalid edition output path');
  if (fs.existsSync(target)) {
    if (fs.lstatSync(target).isSymbolicLink()) throw new Error('Edition output must not be a link');
    fs.rmSync(target, { recursive: true });
  }
}
(async () => {
  // Windows code signing (item 82): publisher name must match the
  // certificate subject exactly; the certificate itself arrives via
  // CSC_LINK/WIN_CSC_LINK (+ CSC_KEY_PASSWORD) env, never from the repo.
  // Signing is opt-in so existing unsigned workflows keep working, but
  // DECK_REQUIRE_SIGNING=1 fails closed instead of shipping unsigned.
  const signingPublisher = String(process.env.WIN_PUBLISHER_NAME || '').trim();
  const signingCert = String(process.env.CSC_LINK || process.env.WIN_CSC_LINK || '').trim();
  const signingReady = !!(signingPublisher && signingCert);
  if (process.env.DECK_REQUIRE_SIGNING === '1' && !signingReady) {
    throw new Error('DECK_REQUIRE_SIGNING=1 but signing is not configured: set WIN_PUBLISHER_NAME (exact certificate subject) and CSC_LINK (or WIN_CSC_LINK). Refusing to ship unsigned.');
  }
  console.log(signingReady ? 'Code signing configured for publisher: ' + signingPublisher : 'Code signing NOT configured (set WIN_PUBLISHER_NAME + CSC_LINK to enable; this build will be unsigned).');
  // Each edition gets a distinct installer identity, shortcuts and profile.
  // Build serially because both use the generated renderer entry point.
  for (const edition of editions) {
    cleanEdition(edition); render(edition, true);
    const torrent = edition === 'torrents';
    // The architecture is part of the filename so x64 and ARM64 copies in
    // side-by-side release folders cannot be mistaken for each other.
    const executableName = (torrent ? 'Deck-Torrents' : 'Deck-Standard') + '-' + ARCH;
    const targets = [UNPACKED ? 'dir' : 'nsis'];
    const config = {
      ...base,
      appId: torrent ? 'app.deck.player.torrents' : 'app.deck.player',
      productName: torrent ? 'Deck Torrents' : 'Deck',
      executableName,
      artifactName: executableName.replace('-' + ARCH, '') + '-${version}-${arch}-win.${ext}',
      directories: { ...base.directories, output: path.relative(ROOT, path.join(DIST, releaseName(edition))) },
      extraMetadata: { deckEdition: edition, ...(torrent ? { name: 'deck-torrents', productName: 'Deck Torrents' } : {}) },
      files: [...base.files, ...(torrent ? ['preload-torrents.js'] : ['!main-modules/torrent-*.js', '!preload-torrents.js', '!renderer/torrent/**/*'])],
      fileAssociations: torrent ? [] : base.fileAssociations,
      publish: torrent ? { ...base.publish, channel: 'torrents' } : base.publish,
      ...(signingReady ? { forceCodeSigning: true } : {}),
      win: { ...base.win, target: targets.map(target => ({ target, arch: [ARCH] })), ...(signingPublisher ? { publisherName: signingPublisher } : {}), ...(signingReady ? { signingHashAlgorithms: ['sha256'] } : {}) },
      nsis: { ...base.nsis, include: torrent ? 'build/torrents-installer.nsh' : 'build/standard-installer.nsh', shortcutName: torrent ? 'Deck Torrents' : 'Deck', artifactName: torrent ? 'Deck-Torrents-Setup-${version}-${arch}.${ext}' : 'Deck-Setup-${version}-${arch}.${ext}' },
    };
    await build({ projectDir: ROOT, targets: Platform.WINDOWS.createTarget(targets, Arch[ARCH]), config, publish: 'never' });
    carryUnpackedResources(edition, config.publish);
    if (ZIP && !UNPACKED) {
      // NSIS adds/signs resources/elevate.exe. Archive the completed runtime
      // afterwards so the portable ZIP carries the same files and signatures.
      const runtime = path.join(DIST, releaseName(edition), ARCH === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked');
      await build({ projectDir: ROOT, prepackaged: runtime,
        targets: Platform.WINDOWS.createTarget(['zip'], Arch[ARCH]),
        config: { ...config, win: { ...config.win, target: [{ target: 'zip', arch: [ARCH] }] } }, publish: 'never' });
    }
  }
  // Latest-only: a build that owns the real dist folder invalidates every
  // staged snapshot, so purge them once packaging has succeeded.
  if (!UNPACKED && DIST === path.resolve(ROOT, 'dist') && (ARCH === 'x64' || ARCH === 'arm64')) {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'clean-dist.js'), '--staging'], { cwd: ROOT, stdio: 'inherit' });
  }
  // Refuse to finish with a second app exe, a stale installer or a duplicate
  // copy anywhere under the output. This also refreshes SHA256SUMS.txt.
  if (!UNPACKED) {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'verify-dist.js'), '--dir=' + path.relative(ROOT, DIST), '--write-sums'], { cwd: ROOT, stdio: 'inherit' });
  }
  if (DIST !== CANONICAL_DIST) {
    console.log('[build-editions] staged output:', path.relative(ROOT, DIST));
  }
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  // Restore the exact renderer files that were in the tree before the build
  // (whichever edition dev was on), even if packaging fails.
  try { restoreRenderer(rendererSnap); }
  catch (e) { console.error('restore renderer snapshot failed; falling back to torrents render', e); render('torrents', true); }
});
