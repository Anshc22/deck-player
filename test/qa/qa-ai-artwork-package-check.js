'use strict';
// Static packaged check for the AI artwork/channel-context release.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), asar = require('@electron/asar');
const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test/output/ai-artwork-release');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const results = [];
const editions = [
  ['standard', 'dist/standard-arm64/win-arm64-unpacked', 'Deck-Standard-arm64.exe'],
  ['torrents', 'dist/arm64/win-arm64-unpacked', 'Deck-Torrents-arm64.exe']
];
for (const [edition, folder, exeName] of editions) {
  const runtime = path.join(ROOT, folder);
  const exe = path.join(runtime, exeName);
  const archive = path.join(runtime, 'resources/app.asar');
  const pe = fs.readFileSync(exe);
  assert.equal(pe.readUInt16LE(pe.readUInt32LE(0x3c) + 4), 0xaa64, edition + ': ARM64 PE header');
  for (const file of ['main.js', 'preload.js', 'main-modules/ai-images.js', 'renderer/index.html']) {
    assert.equal(sha(asar.extractFile(archive, path.normalize(file))), sha(fs.readFileSync(path.join(ROOT, file))), edition + ': ' + file + ' must match source');
  }
  const bundled = asar.listPackage(archive).map(f => f.replace(/\\/g, '/').replace(/^\//, ''));
  assert.ok(bundled.includes('main-modules/ai-images.js'), edition + ': ai-images module bundled');
  const deck = asar.extractFile(archive, 'renderer/deck.js').toString();
  const min = asar.extractFile(archive, 'renderer/deck.min.js').toString();
  for (const marker of ['images:Array.isArray(options.images)', 'setAiVision', 'channelDescription', 'channelRecent', 'channelSubsDelta', 'liveUptimeMinutes', 'queuePosition', 'watchSessions', 'deckAiChanTrend', 'aiArtForVideo']) {
    assert.ok(deck.includes(marker), edition + ': renderer marker ' + marker);
    assert.ok(min.includes(marker), edition + ': minified marker ' + marker);
  }
  const main = asar.extractFile(archive, 'main.js').toString();
  const preload = asar.extractFile(archive, 'preload.js').toString();
  assert.ok(main.includes("ipcMain.handle('ai-image'"), edition + ': ai-image IPC');
  assert.ok(preload.includes('aiImage:'), edition + ': aiImage bridge');
  for (const support of ['resources/app-update.yml', 'resources/elevate.exe']) assert.ok(fs.existsSync(path.join(runtime, support)), edition + ': ' + support + ' retained');
  const metadata = JSON.parse(asar.extractFile(archive, 'package.json'));
  assert.equal(metadata.deckEdition, edition);
  const stat = fs.statSync(exe);
  results.push({
    edition, path: exe, bytes: stat.size, builtAt: stat.mtime.toISOString(),
    sha256: sha(pe), asarSha256: sha(fs.readFileSync(archive)),
    aiImages: true, markers: true, supportFiles: true
  });
  console.log('PASS ' + edition + ' packaged AI artwork context (' + stat.size + ' bytes)');
}
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'packages.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log('Packaged check passed for ' + results.length + ' editions.');
