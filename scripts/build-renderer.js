// Builds renderer/index.html from the parts in renderer/src/ (order in
// renderer/src/manifest.json). Parts are joined byte-for-byte — no
// transforms — so the app runs exactly the code in the parts.
//
//   node scripts/build-renderer.js            build (validates parts first)
//   node scripts/build-renderer.js --check    fail if index.html != parts (hand edits / stale build)
//   node scripts/build-renderer.js --where N  map index.html line N to its part + line
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'renderer', 'src');
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
const OUTPUT = path.join(ROOT, manifest.output);
// Hash of the last index.html this script wrote: a mismatch means someone
// edited index.html by hand, and building would silently throw that away.
const STAMP = path.join(SRC, '.last-build.sha256');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function loadParts() {
  return manifest.parts.map((rel) => {
    const file = path.join(SRC, rel);
    if (!fs.existsSync(file)) throw new Error('missing part: renderer/src/' + rel);
    return { rel, bytes: fs.readFileSync(file) };
  });
}

function lineCount(buf) {
  let n = 0;
  for (let i = 0; i < buf.length; i++) if (buf[i] === 0x0a) n++;
  return n;
}

// Every JS part is a run of complete statements inside the app's one wrapper
// function (so parts can be cut, reordered only deliberately, and linted);
// every CSS part has balanced braces. A bad cut or unfinished edit fails here.
function validate(parts) {
  const problems = [];
  for (const p of parts) {
    const text = p.bytes.toString('utf8');
    if (p.rel.startsWith('js/') && !/iife-(open|close)\.js$/.test(p.rel)) {
      try { new Function(text); } catch (e) { problems.push(p.rel + ': ' + e.message); }
    }
    if (p.rel.endsWith('.css')) {
      const bare = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '');
      let depth = 0, low = 0;
      for (const c of bare) { if (c === '{') depth++; else if (c === '}') { depth--; low = Math.min(low, depth); } }
      if (depth !== 0 || low < 0) problems.push(p.rel + ': unbalanced { } in CSS');
    }
  }
  if (problems.length) {
    console.error('renderer parts are invalid:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
}

const args = process.argv.slice(2);
const parts = loadParts();

if (args[0] === '--where') {
  const want = parseInt(args[1], 10);
  if (!(want > 0)) { console.error('usage: --where <index.html line number>'); process.exit(2); }
  let first = 1;
  for (const p of parts) {
    const n = lineCount(p.bytes);
    if (want < first + n) { console.log('renderer/src/' + p.rel + ':' + (want - first + 1)); process.exit(0); }
    first += n;
  }
  console.error('line ' + want + ' is past the end (' + (first - 1) + ' lines)');
  process.exit(1);
}

validate(parts);
const built = Buffer.concat(parts.map(p => p.bytes));

if (args[0] === '--check') {
  const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT) : Buffer.alloc(0);
  if (!current.equals(built)) {
    console.error(manifest.output + ' does not match renderer/src/. Edit the parts in renderer/src/ ' +
      '(not index.html), then run: npm run build:renderer');
    process.exit(1);
  }
  console.log(manifest.output + ' is up to date (' + parts.length + ' parts).');
  process.exit(0);
}

const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT) : null;
const stamp = fs.existsSync(STAMP) ? fs.readFileSync(STAMP, 'utf8').trim() : '';
if (current && current.equals(built)) {
  console.log(manifest.output + ' already up to date (' + parts.length + ' parts).');
} else if (current && stamp && sha(current) !== stamp && !args.includes('--force')) {
  console.error(manifest.output + ' was edited directly since the last build — those edits would be lost.\n' +
    'Move them into renderer/src/ and rebuild, or run with --force to discard them.');
  process.exit(1);
} else {
  fs.writeFileSync(OUTPUT, built);
  console.log('built ' + manifest.output + ' from ' + parts.length + ' parts (' + built.length + ' bytes).');
}
fs.writeFileSync(STAMP, sha(built) + '\n');
