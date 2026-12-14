// Keeps dist/ to latest-only: wipes previous installers, zips, unpacked
// dirs, update metadata and .staging snapshots before a build, so a stale
// arch or an older exe can never sit next to (or be mistaken for) the fresh
// one. Everything here regenerates.
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'dist');
const purgeStaging = process.argv.includes('--staging') || process.argv.includes('--all');
let n = 0;
function remove(target, expectedParent) {
  if (path.dirname(target) !== expectedParent || !target.startsWith(root + path.sep) || fs.lstatSync(target).isSymbolicLink()) {
    throw new Error('Unsafe dist cleanup target: ' + target);
  }
  fs.rmSync(target, { recursive: true, force: true });
  n++;
}
try {
  if (!fs.existsSync(dir)) process.exit(0);
  for (const f of fs.readdirSync(dir)) {
    if (/^(Deck-.*\.exe|Deck-.*-win\.zip|win(-arm64)?-unpacked|.*\.blockmap|latest\.yml|builder-debug\.yml)$/.test(f)) {
      remove(path.resolve(dir, f), dir);
    }
  }
  if (purgeStaging) {
    const staging = path.join(dir, '.staging');
    if (fs.existsSync(staging)) remove(staging, dir);
  }
} catch (e) { console.error('clean-dist: ' + e.message); process.exit(1); }
console.log('clean-dist: removed ' + n + ' stale entr' + (n === 1 ? 'y' : 'ies') +
  (purgeStaging ? ' (including .staging)' : ''));
