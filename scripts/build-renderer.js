// Builds renderer/index.html + renderer/deck.js from the parts in
// renderer/src/ (order in renderer/src/manifest.json). Parts are joined
// byte-for-byte — no transforms — so the app runs exactly the code in the
// parts. The one inline <script> body goes to deck.js (loaded with
// <script src="deck.js">): an inline script keeps a second copy of its
// 2.5 MB source in every window (main, pop-out panels, wall, PiP).
//
//   node scripts/build-renderer.js                 build (validates parts first)
//   node scripts/build-renderer.js --check         fail if the output != parts (hand edits / stale build)
//   node scripts/build-renderer.js --where N       map line N of the joined parts to its part + line
//   node scripts/build-renderer.js --where deck.js:N   map deck.js line N (stack traces) to its part + line
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'renderer', 'src');
const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
const OUTPUT = path.join(ROOT, manifest.output);
const OUTPUT_JS = path.join(path.dirname(OUTPUT), 'deck.js');
const JS_TAG = Buffer.from('<script src="deck.js"></script>');
// Joined parts -> { html, js }: the last bare <script>…</script> body moves to deck.js.
function split(built) {
  const open = Buffer.from('<script>'), close = Buffer.from('</script>');
  const a = built.lastIndexOf(open);
  const b = a < 0 ? -1 : built.indexOf(close, a);
  if (a < 0 || b < 0) throw new Error('no inline <script> in the parts');
  return { html: Buffer.concat([built.subarray(0, a), JS_TAG, built.subarray(b + close.length)]), js: built.subarray(a + open.length, b), jsLine: lineCount(built.subarray(0, a + open.length)) + 1 };
}
// Hash of the last index.html this script wrote: a mismatch means someone
// edited index.html by hand, and building would silently throw that away.
const STAMP = path.join(SRC, '.last-build.sha256');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function loadParts() {
  return manifest.parts.map((rel) => {
    const file = path.join(SRC, rel);
    if (!fs.existsSync(file)) throw new Error('missing part: renderer/src/' + rel);
    const raw = fs.readFileSync(file);
    // A UTF-8 BOM mid-stylesheet breaks the next selector: drop it.
    return { rel, bytes: (raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) ? raw.subarray(3) : raw };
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
  const jsm = /^deck\.js:(\d+)$/.exec(String(args[1] || ''));
  const want = jsm ? split(Buffer.concat(parts.map(p => p.bytes))).jsLine + (+jsm[1]) - 1 : parseInt(args[1], 10);
  if (!(want > 0)) { console.error('usage: --where <line> | --where deck.js:<line>'); process.exit(2); }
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
const joined = Buffer.concat(parts.map(p => p.bytes));
const out = split(joined);
const built = out.html;
const curJs = () => (fs.existsSync(OUTPUT_JS) ? fs.readFileSync(OUTPUT_JS) : Buffer.alloc(0));

if (args[0] === '--check') {
  const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT) : Buffer.alloc(0);
  if (!current.equals(built) || !curJs().equals(out.js)) {
    console.error(manifest.output + ' does not match renderer/src/. Edit the parts in renderer/src/ ' +
      '(not index.html), then run: npm run build:renderer');
    process.exit(1);
  }
  console.log(manifest.output + ' is up to date (' + parts.length + ' parts).');
  process.exit(0);
}

// The stamp covers both files: html + deck.js as last written.
const both = (h, j) => Buffer.concat([h, Buffer.from('\n--deck.js--\n'), j]);
const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT) : null;
const stamp = fs.existsSync(STAMP) ? fs.readFileSync(STAMP, 'utf8').trim() : '';
// Older builds inlined the script (no deck.js): that output is ours, not a hand edit.
const legacy = current && !fs.existsSync(OUTPUT_JS) && stamp && sha(current) === stamp;
if (current && current.equals(built) && curJs().equals(out.js)) {
  console.log(manifest.output + ' + deck.js already up to date (' + parts.length + ' parts).');
} else if (current && stamp && !legacy && sha(both(current, curJs())) !== stamp && !args.includes('--force')) {
  console.error(manifest.output + ' or deck.js was edited directly since the last build — those edits would be lost.\n' +
    'Move them into renderer/src/ and rebuild, or run with --force to discard them.');
  process.exit(1);
} else {
  fs.writeFileSync(OUTPUT, built);
  fs.writeFileSync(OUTPUT_JS, out.js);
  console.log('built ' + manifest.output + ' + deck.js from ' + parts.length + ' parts (' + (built.length + out.js.length) + ' bytes).');
}
fs.writeFileSync(STAMP, sha(both(built, out.js)) + '\n');
