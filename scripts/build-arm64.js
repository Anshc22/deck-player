'use strict';
// The arm64 release ships the Torrents edition into dist/arm64 with explicit
// Deck-Torrents-arm64 names so it cannot be mistaken for the Standard build.
// Run it AFTER scripts/build-editions.js (that leaves the torrents renderer in
// place); standalone, render first:
//   node scripts/build-renderer.js --edition=torrents && node scripts/minify-renderer.js
const path = require('path');
const cp = require('child_process');
const { build, Platform, Arch } = require('electron-builder');
const ROOT = path.resolve(__dirname, '..');
const base = require('../package.json').build;
const OUT = path.resolve(ROOT, process.env.DECK_BUILD_OUTPUT || 'dist/arm64');
if (path.basename(OUT) !== 'arm64' || !OUT.startsWith(ROOT + path.sep)) throw new Error('arm64 output must be dist/arm64');
function renderTorrents() {
  const cp = require('child_process');
  cp.execFileSync(process.execPath, [path.join(__dirname, 'build-renderer.js'), '--edition=torrents'], { cwd: ROOT, stdio: 'inherit' });
  cp.execFileSync(process.execPath, [path.join(__dirname, 'minify-renderer.js')], { cwd: ROOT, stdio: 'inherit' });
}
(async () => {
  const fs = require('fs');
  if (fs.existsSync(OUT)) fs.rmSync(OUT, { recursive: true });
  await build({
    projectDir: ROOT,
    targets: Platform.WINDOWS.createTarget(['nsis', 'zip'], Arch.arm64),
    config: {
      ...base,
      directories: { ...base.directories, output: path.relative(ROOT, OUT) },
      executableName: 'Deck-Torrents-arm64',
      artifactName: 'Deck-Torrents-${version}-${arch}-win.${ext}',
      extraMetadata: { deckEdition: 'torrents' },
      // Torrents edition payload: keep the torrent modules and their preload.
      files: [...base.files, 'preload-torrents.js'],
      win: { ...base.win, target: [{ target: 'nsis', arch: ['arm64'] }, { target: 'zip', arch: ['arm64'] }] },
      nsis: { ...base.nsis, include: 'build/torrents-installer.nsh', shortcutName: 'Deck Torrents', artifactName: 'Deck-Torrents-Setup-${version}-${arch}.${ext}' },
    },
    publish: 'never',
  });
  const defaultOut = path.join(ROOT, 'dist', 'arm64');
  if (OUT === defaultOut) {
    // A successful default-folder build replaces every staged snapshot.
    cp.execFileSync(process.execPath, [path.join(__dirname, 'clean-dist.js'), '--staging'], { cwd: ROOT, stdio: 'inherit' });
  }
  // Latest-only guard plus a fresh checksum manifest for this release.
  cp.execFileSync(process.execPath, [
    path.join(__dirname, 'verify-dist.js'),
    '--dir=' + path.relative(ROOT, OUT === defaultOut ? path.join(ROOT, 'dist') : OUT),
    '--write-sums',
  ], { cwd: ROOT, stdio: 'inherit' });
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  // Restore the normal development renderer even if packaging fails.
  renderTorrents();
});
