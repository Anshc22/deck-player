'use strict';
// Latest-only release guard. Fails when dist keeps a stale, extra or duplicate
// executable, when a release folder has more than one app exe or installer, or
// when SHA256SUMS.txt no longer matches the files on disk.
//   node scripts/verify-dist.js                 scan dist/, warn on stale builds
//   node scripts/verify-dist.js --write-sums    rewrite every release manifest
//   node scripts/verify-dist.js --require-all   all four releases must exist
//   node scripts/verify-dist.js --strict        warnings fail the check
//   node scripts/verify-dist.js --dir=path      scan one release or a staging root
//   node scripts/verify-dist.js --allow-unpacked  EXE-only build without an installer
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DIST_ROOT = path.join(ROOT, 'dist');
const argv = process.argv.slice(2);
const has = name => argv.includes('--' + name);
const option = name => {
  const prefix = '--' + name + '=';
  const found = argv.find(arg => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : '';
};
const DIST = path.resolve(ROOT, option('dir') || 'dist');
const WRITE_SUMS = has('write-sums');
const REQUIRE_ALL = has('require-all');
const ALLOW_UNPACKED = has('allow-unpacked');
const VERSION = require('../package.json').version;

if (DIST !== DIST_ROOT && !DIST.startsWith(DIST_ROOT + path.sep)) {
  console.error('[verify-dist] refusing to scan outside dist: ' + DIST);
  process.exit(2);
}
if (!fs.existsSync(DIST)) {
  console.error('[verify-dist] missing release folder: ' + DIST);
  process.exit(1);
}

const RELEASES = ['standard', 'torrents', 'arm64', 'standard-arm64'];
const RX_APP = /^Deck-(Standard|Torrents)-(x64|arm64)\.exe$/;
const RX_SETUP = /^Deck(?:-Torrents)?-Setup-(\d+\.\d+\.\d+)-(x64|arm64)\.exe$/;
const RX_UNPACKED = /^win(-arm64)?-unpacked$/;
const errors = [];
const warnings = [];
const fail = message => errors.push(message);
const warn = message => warnings.push(message);

function childEntries(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch (_) { return []; }
}
function isReleaseDir(dir) {
  const entries = childEntries(dir);
  return entries.some(entry => entry.isDirectory() && RX_UNPACKED.test(entry.name)) ||
    entries.some(entry => entry.isFile() && RX_SETUP.test(entry.name));
}
function listFiles(dir) {
  const files = [];
  for (const entry of childEntries(dir)) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) { warn('skipping symbolic link: ' + path.relative(DIST, full)); continue; }
    if (entry.isDirectory()) files.push(...listFiles(full));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}
function inside(dir, file) { return file === dir || file.startsWith(dir + path.sep); }
function relative(file) { return path.relative(DIST, file).replace(/\\/g, '/'); }

const releaseDirs = isReleaseDir(DIST)
  ? [DIST]
  : childEntries(DIST).filter(entry => entry.isDirectory())
      .map(entry => path.join(DIST, entry.name))
      .filter(isReleaseDir);

if (REQUIRE_ALL && DIST === DIST_ROOT) {
  for (const name of RELEASES) {
    if (!releaseDirs.includes(path.join(DIST_ROOT, name))) fail('required release is missing: dist/' + name);
  }
}
if (!releaseDirs.length) fail('no release folders found under ' + DIST);

const files = listFiles(DIST);
const exes = files.filter(file => /\.exe$/i.test(file));
const members = new Map(releaseDirs.map(dir => [dir, []]));
const hashCache = new Map();
function sha256(file) {
  if (!hashCache.has(file)) {
    hashCache.set(file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  }
  return hashCache.get(file);
}
function releaseOf(file) {
  return releaseDirs.find(dir => inside(dir, file)) || '';
}
function isHelper(file) {
  return path.basename(file).toLowerCase() === 'elevate.exe' &&
    path.basename(path.dirname(file)).toLowerCase() === 'resources';
}

for (const exe of exes) {
  const dir = releaseOf(exe);
  if (!dir) { fail('stale executable outside a release folder: ' + relative(exe)); continue; }
  members.get(dir).push(exe);
}

const expected = {
  standard: { edition: 'Standard', arch: 'x64' },
  torrents: { edition: 'Torrents', arch: 'x64' },
  arm64: { edition: 'Torrents', arch: 'arm64' },
  'standard-arm64': { edition: 'Standard', arch: 'arm64' }
};
const appExes = [];
const setupExes = [];

for (const dir of releaseDirs) {
  const label = path.relative(DIST, dir) || path.basename(dir);
  const name = path.basename(dir);
  const want = expected[name] || expected[label.split('/').pop()] || null;
  const owned = members.get(dir);
  const apps = [];
  const setups = [];
  const unexpected = [];

  for (const exe of owned) {
    const base = path.basename(exe);
    const parent = path.basename(path.dirname(exe));
    if (isHelper(exe)) continue;
    if (path.dirname(exe) === dir && RX_SETUP.test(base)) { setups.push(exe); continue; }
    if (RX_APP.test(base) && RX_UNPACKED.test(parent)) { apps.push(exe); continue; }
    unexpected.push(exe);
  }

  if (unexpected.length) {
    for (const exe of unexpected) {
      const base = path.basename(exe);
      const hint = /^(Deck|Deck-Standard|Deck-Torrents)\.exe$/i.test(base)
        ? ' (legacy executable name)'
        : '';
      fail(label + ': unexpected executable ' + relative(exe) + hint);
    }
  }
  if (apps.length !== 1) {
    fail(label + ': expected exactly one app executable, found ' + apps.length +
      (apps.length ? ' (' + apps.map(relative).join(', ') + ')' : ''));
  }
  if (setups.length > 1) {
    fail(label + ': more than one installer kept (' + setups.map(relative).join(', ') + ')');
  }
  if (!setups.length && !ALLOW_UNPACKED) {
    warn(label + ': no installer next to the app executable');
  }
  if (apps.length) {
    const app = apps[0];
    appExes.push(app);
    const match = RX_APP.exec(path.basename(app));
    if (want && (match[1] !== want.edition || match[2] !== want.arch)) {
      fail(label + ': app executable has the wrong edition/arch (' + path.basename(app) + ')');
    }
  }
  for (const setup of setups) {
    setupExes.push(setup);
    const match = RX_SETUP.exec(path.basename(setup));
    if (match[1] !== VERSION) {
      fail(label + ': installer version ' + match[1] + ' does not match package.json ' + VERSION);
    }
    if (want && match[2] !== want.arch) {
      fail(label + ': installer architecture ' + match[2] + ' does not match ' + want.arch);
    }
  }
}

// Byte-identical executables are duplicate copies, except Electron's shared
// elevate.exe helper that every unpacked runtime legitimately carries.
const contentExes = [...appExes, ...setupExes];
const byHash = new Map();
for (const exe of contentExes) {
  const digest = sha256(exe);
  if (!byHash.has(digest)) byHash.set(digest, []);
  byHash.get(digest).push(exe);
}
for (const paths of byHash.values()) {
  if (paths.length > 1) {
    fail('duplicate executable content: ' + paths.map(relative).join(' <-> '));
  }
}

// --- ASAR identity, edition purity, content freshness, Electron fuses ---
function asarEntry(asarPath, entryPath) {
  try {
    const data = fs.readFileSync(asarPath);
    const hs = data.readUInt32LE(12);
    let node = JSON.parse(data.subarray(16, 16 + hs).toString('utf8'));
    for (const part of entryPath.split('/')) {
      node = node && node.files ? node.files[part] : null;
      if (!node) return null;
    }
    if (node.unpacked || typeof node.offset === 'undefined') return null;
    const base = 16 + hs + ((4 - ((16 + hs) % 4)) % 4); // entries are 4-byte aligned after the header
    const off = base + Number(node.offset);
    const buf = data.subarray(off, off + node.size);
    return { hash: crypto.createHash('sha256').update(buf).digest('hex'), text: buf.toString('utf8') };
  } catch (_) { return null; }
}
const fusePromises = [];
for (const exe of appExes) {
  const asarPath = path.join(path.dirname(exe), 'resources', 'app.asar');
  const edition = /Torrents/i.test(path.basename(exe)) ? 'torrents' : 'standard';
  const pkgEntry = asarEntry(asarPath, 'package.json');
  if (!pkgEntry) {
    fail(relative(exe) + ': resources/app.asar missing, unreadable, or package.json unpacked');
  } else {
    let pkg = null;
    try { pkg = JSON.parse(pkgEntry.text); } catch (_) { fail(relative(exe) + ': packaged package.json is not valid JSON'); }
    if (pkg) {
      if (pkg.version !== VERSION) fail(relative(exe) + ': packaged version ' + pkg.version + ' != package.json ' + VERSION);
      if (pkg.deckEdition !== edition) fail(relative(exe) + ': packaged deckEdition ' + pkg.deckEdition + ' != folder edition ' + edition);
      console.log('[verify-dist] identity ' + relative(exe) + ': edition=' + pkg.deckEdition + ' version=' + pkg.version);
    }
  }
  const hasTorrent = !!asarEntry(asarPath, 'main-modules/torrent-browser.js');
  if (edition === 'standard' && hasTorrent) fail(relative(exe) + ': Standard ASAR must not contain torrent modules');
  if (edition === 'torrents' && !hasTorrent) fail(relative(exe) + ': Torrents ASAR is missing torrent modules');
}
function buildEditionRendererInMemory(edition) {
  const srcDir = path.join(ROOT, 'renderer', 'src');
  const manifest = JSON.parse(fs.readFileSync(path.join(srcDir, 'manifest.json'), 'utf8'));
  const rels = manifest.parts.filter(rel => edition !== 'standard' || rel !== 'js/175-torrent-entry.js');
  const bufs = rels.map((rel) => {
    const raw = fs.readFileSync(path.join(srcDir, rel));
    return (raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) ? raw.subarray(3) : raw;
  });
  const joined = Buffer.concat(bufs);
  const open = Buffer.from('<script>'), close = Buffer.from('</script>');
  const a = joined.lastIndexOf(open);
  const b = a < 0 ? -1 : joined.indexOf(close, a);
  if (a < 0 || b < 0) throw new Error('no inline <script> in renderer/src parts');
  let htmlStr = Buffer.concat([joined.subarray(0, a), Buffer.from('<script src="deck.js"></script>'), joined.subarray(b + close.length)]).toString('utf8');
  const jsBuf = joined.subarray(a + open.length, b);
  const headEnd = htmlStr.indexOf('</head>');
  if (headEnd >= 0) {
    let head = htmlStr.slice(0, headEnd);
    const re = /[ \t]*<script\s+src="(shared\/[^"]+\.js)"><\/script>[ \t]*\r?\n?/g;
    const matches = head.match(re);
    if (matches && matches.length >= 2) {
      let replacedFirst = false;
      head = head.replace(re, () => {
        if (!replacedFirst) { replacedFirst = true; return '<script src="shared/head-bundle.js"></script>\n'; }
        return '';
      });
    }
    head = head.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => {
      let out = '', inStr = '', esc = false, i = 0, n = css.length;
      while (i < n) {
        const ch = css[i];
        if (inStr) {
          out += ch;
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === inStr) inStr = '';
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") { inStr = ch; out += ch; i++; continue; }
        if (ch === '/' && css[i + 1] === '*') {
          const end = css.indexOf('*/', i + 2);
          i = end < 0 ? n : end + 2;
          continue;
        }
        out += ch;
        i++;
      }
      const min = out
        .replace(/[ \t]*\r?\n[ \t]*/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
      return '<style>' + min + '</style>';
    });
    htmlStr = head + htmlStr.slice(headEnd);
  }
  return { html: Buffer.from(htmlStr, 'utf8'), js: jsBuf };
}
{
  const expectedCache = new Map();
  let esbuild = null, esbuildErr = '';
  try { esbuild = require('esbuild'); } catch (e) { esbuildErr = (e && e.message) || String(e); }
  const getExpected = (edition) => {
    if (!expectedCache.has(edition)) {
      const built = buildEditionRendererInMemory(edition);
      const htmlHash = crypto.createHash('sha256').update(built.html).digest('hex');
      let minHash = null;
      if (esbuild) {
        const out = esbuild.transformSync(built.js.toString('utf8'), { loader: 'js', minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, keepNames: true, legalComments: 'none', charset: 'utf8', target: 'chrome120' });
        minHash = crypto.createHash('sha256').update(out.code).digest('hex');
      }
      expectedCache.set(edition, { htmlHash, minHash });
    }
    return expectedCache.get(edition);
  };
  for (const exe of appExes) {
    const edition = /Torrents/i.test(path.basename(exe)) ? 'torrents' : 'standard';
    const asarPath = path.join(path.dirname(exe), 'resources', 'app.asar');
    const idxEntry = asarEntry(asarPath, 'renderer/index.html');
    const minEntry = asarEntry(asarPath, 'renderer/deck.min.js');
    if (!idxEntry) fail(relative(exe) + ': ' + edition + ' ASAR is missing renderer/index.html');
    if (!minEntry) fail(relative(exe) + ': ' + edition + ' ASAR is missing renderer/deck.min.js');
    if (!idxEntry && !minEntry) continue;
    let exp = null;
    try { exp = getExpected(edition); }
    catch (e) { fail(relative(exe) + ': failed to compute expected ' + edition + ' renderer from renderer/src: ' + ((e && e.message) || e)); continue; }
    if (idxEntry && idxEntry.hash !== exp.htmlHash) {
      fail(relative(exe) + ': ' + edition + ' ASAR renderer/index.html differs from renderer/src build (renderer changed after packaging)');
    }
    if (minEntry) {
      if (!exp.minHash) {
        warn(relative(exe) + ': ASAR renderer/deck.min.js content check skipped (esbuild unavailable: ' + esbuildErr + ')');
      } else if (minEntry.hash !== exp.minHash) {
        fail(relative(exe) + ': ' + edition + ' ASAR renderer/deck.min.js differs from renderer/src minified (source newer than packaged build)');
      }
    }
  }
}
{
  let fusesMod = null, fuseErr = '', fuseState = null;
  try { fusesMod = require('@electron/fuses'); } catch (e) { fuseErr = e.message; }
  try { fuseState = (fusesMod && fusesMod.FuseState) || require('@electron/fuses/dist/constants').FuseState; } catch (_) { fuseState = { DISABLE: 48, ENABLE: 49 }; }
  if (!fusesMod || typeof fusesMod.getCurrentFuseWire !== 'function') {
    warn('@electron/fuses unavailable (' + (fuseErr || 'missing getCurrentFuseWire') + ') — fuse verification skipped');
  } else {
    const want = [
      [fusesMod.FuseV1Options.RunAsNode, false, 'RunAsNode'],
      [fusesMod.FuseV1Options.EnableNodeOptionsEnvironmentVariable, false, 'EnableNodeOptionsEnvironmentVariable'],
      [fusesMod.FuseV1Options.EnableNodeCliInspectArguments, true, 'EnableNodeCliInspectArguments'], // Playwright QA harness launches packaged builds with --inspect=0; disabling hangs every packaged suite
      [fusesMod.FuseV1Options.EnableEmbeddedAsarIntegrityValidation, true, 'EnableEmbeddedAsarIntegrityValidation'],
      [fusesMod.FuseV1Options.OnlyLoadAppFromAsar, true, 'OnlyLoadAppFromAsar']
    ];
    for (const exe of appExes) {
      fusePromises.push((async () => {
        let wire;
        try { wire = await fusesMod.getCurrentFuseWire(exe); }
        catch (e) { fail(relative(exe) + ': fuse read failed: ' + (e && e.message || e)); return; }
        for (const [key, expectedOn, name] of want) {
          const state = wire ? wire[key] : undefined;
          if (expectedOn && state !== fuseState.ENABLE) fail(relative(exe) + ': fuse ' + name + ' is not ENABLED');
          if (!expectedOn && state !== fuseState.DISABLE) fail(relative(exe) + ': fuse ' + name + ' is not DISABLED');
        }
      })());
    }
  }
}

// A newer runtime source than the packaged app means this release is stale.
const sourceRoots = [
  'package.json', 'main.js', 'preload.js', 'preload-website.js', 'preload-torrents.js',
  'main-modules', 'renderer/src', 'renderer/shared', 'renderer/torrent', 'renderer/worklets',
  'assets', 'build'
];
let newestSource = 0;
for (const root of sourceRoots) {
  const full = path.join(ROOT, root);
  if (!fs.existsSync(full)) continue;
  const stat = fs.statSync(full);
  const list = stat.isDirectory() ? listFiles(full) : [full];
  for (const file of list) {
    if (path.basename(file) === '.last-build.sha256') continue;
    const mtime = fs.statSync(file).mtimeMs;
    if (mtime > newestSource) newestSource = mtime;
  }
}
if (newestSource) {
  for (const exe of appExes) {
    if (fs.statSync(exe).mtimeMs + 2000 < newestSource) {
      warn(relative(exe) + ' is older than the newest runtime source (' +
        new Date(newestSource).toLocaleString() + ')');
    }
  }
}

function writeSums(dir) {
  const list = listFiles(dir)
    .filter(file => path.basename(file) !== 'SHA256SUMS.txt')
    .map(file => ({ file, rel: path.relative(dir, file).replace(/\\/g, '/') }))
    .sort((a, b) => a.rel.toLowerCase().localeCompare(b.rel.toLowerCase()) ||
      a.rel.localeCompare(b.rel));
  const text = list.map(item => sha256(item.file) + '  ' + item.rel).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), text, 'utf8');
  console.log('[verify-dist] wrote ' + path.join(path.relative(DIST, dir) || '.', 'SHA256SUMS.txt') +
    ' (' + list.length + ' files)');
}

(async () => {
  if (fusePromises.length) await Promise.all(fusePromises);
  if (has('strict')) errors.push(...warnings.splice(0));

  for (const dir of releaseDirs) {
    const label = path.relative(DIST, dir) || path.basename(dir);
    const manifest = path.join(dir, 'SHA256SUMS.txt');
    const owned = members.get(dir).filter(exe => !isHelper(exe));
    if (WRITE_SUMS) {
      if (!errors.length) writeSums(dir);
      continue;
    }
    if (!fs.existsSync(manifest)) {
      warn(label + ': SHA256SUMS.txt is missing');
      continue;
    }
    const listed = new Map();
    const lines = fs.readFileSync(manifest, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const match = /^([0-9a-f]{64})\s+(.+)$/i.exec(line);
      if (!match) { fail(label + ': malformed SHA256SUMS.txt line: ' + line.slice(0, 80)); continue; }
      const abs = path.resolve(dir, match[2]);
      if (!inside(dir, abs)) { fail(label + ': checksum path escapes the release folder: ' + match[2]); continue; }
      if (!fs.existsSync(abs)) { fail(label + ': checksummed file is missing: ' + match[2]); continue; }
      const actual = sha256(abs);
      if (actual !== match[1].toLowerCase()) fail(label + ': checksum mismatch: ' + match[2]);
      listed.set(path.relative(dir, abs).replace(/\\/g, '/'), true);
    }
    const ownedSet = new Set(owned.map(exe => path.relative(dir, exe).replace(/\\/g, '/')));
    for (const rel of ownedSet) {
      if (!listed.has(rel)) fail(label + ': executable is not listed in SHA256SUMS.txt: ' + rel);
    }
    for (const file of listFiles(dir)) {
      if (path.basename(file) === 'SHA256SUMS.txt') continue;
      const rel = path.relative(dir, file).replace(/\\/g, '/');
      if (!ownedSet.has(rel) && !listed.has(rel)) {
        fail(label + ': file is not listed in SHA256SUMS.txt: ' + rel);
      }
    }
  }

  if (has('strict')) errors.push(...warnings.splice(0));

  for (const dir of releaseDirs) {
    const label = path.relative(DIST, dir) || path.basename(dir);
    const owned = members.get(dir).filter(exe => !isHelper(exe));
    console.log('[verify-dist] ' + label + ': ' + (owned.map(relative).join(', ') || 'no executables'));
  }
  for (const message of warnings) console.log('[verify-dist] WARN ' + message);
  for (const message of errors) console.log('[verify-dist] ERROR ' + message);
  if (errors.length) {
    console.log('[verify-dist] FAILED with ' + errors.length + ' error(s)' +
      (warnings.length ? ' and ' + warnings.length + ' warning(s)' : '') +
      '. Run: npm run clean:dist');
    process.exit(1);
  }
  console.log('[verify-dist] PASS ' + releaseDirs.length + ' release(s), ' + exes.length +
    ' executable(s), no stale or duplicate copies' +
    (warnings.length ? ' (' + warnings.length + ' warning(s))' : ''));
})().catch(e => { console.log('[verify-dist] ERROR fuse verification crashed: ' + (e && e.message || e)); process.exit(1); });
