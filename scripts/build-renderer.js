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
const CHAPTER_CSS = path.join(path.dirname(OUTPUT), 'shared', 'chapter-browser.css');
const HEAD_BUNDLE = path.join(path.dirname(OUTPUT), 'shared', 'head-bundle.js');
const LAZY_SRC_DIR = path.join(SRC, 'lazy');
const LAZY_OUT_DIR = path.join(path.dirname(OUTPUT), 'shared', 'lazy');
const JS_TAG = Buffer.from('<script src="deck.js"></script>');
function bundleHeadScripts(htmlBuf) {
  const html = htmlBuf.toString('utf8');
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return { html: htmlBuf, bundle: null };
  const head = html.slice(0, headEnd);
  const re = /[ \t]*<script\s+src="(shared\/[^"]+\.js)"><\/script>[ \t]*\r?\n?/g;
  const srcs = [];
  let firstIdx = -1;
  let m;
  while ((m = re.exec(head)) !== null) {
    if (firstIdx < 0) firstIdx = m.index;
    srcs.push(m[1]);
  }
  if (srcs.length < 2) return { html: htmlBuf, bundle: null };
  const chunks = srcs.map((rel) => {
    const file = path.join(path.dirname(OUTPUT), rel);
    if (!fs.existsSync(file)) throw new Error('missing head script: renderer/' + rel);
    const raw = fs.readFileSync(file);
    const clean = (raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) ? raw.subarray(3) : raw;
    return '// === ' + rel + ' ===\n' + clean.toString('utf8');
  });
  const bundleStr = chunks.join('\n;\n') + '\n';
  try { new Function(bundleStr); } catch (e) {
    throw new Error('head-bundle.js syntax error: ' + e.message);
  }
  let replacedFirst = false;
  const newHead = head.replace(re, () => {
    if (!replacedFirst) {
      replacedFirst = true;
      return '<script src="shared/head-bundle.js"></script>\n';
    }
    return '';
  });
  return { html: Buffer.from(newHead + html.slice(headEnd), 'utf8'), bundle: Buffer.from(bundleStr, 'utf8'), count: srcs.length };
}
function minifyInlineStyle(htmlBuf) {
  const html = htmlBuf.toString('utf8');
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return htmlBuf;
  const head = html.slice(0, headEnd);
  // Compact comments and whitespace inside inline <style> blocks without
  // touching string literals or CSS calc() spaces, keeping balanced <style> tags.
  const compacted = head.replace(/<style>([\s\S]*?)<\/style>/g, (_, css) => {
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
  return Buffer.from(compacted + html.slice(headEnd), 'utf8');
}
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

function loadParts(edition) {
  const ed = edition || (process.argv.includes('--edition=standard') ? 'standard' : 'torrents');
  return manifest.parts.filter(rel => ed !== 'standard' || rel !== 'js/175-torrent-entry.js').map((rel) => {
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
  // CSP gates the renderer's network: `https:` does not cover `wss:`, so a
  // missing connect-src silently kills Twitch/Kick chat and OBS sockets.
  const head = parts.find(p => p.rel === 'html/00-head.html');
  if (head) {
    const m = /http-equiv="Content-Security-Policy"[^>]*content="([^"]*)"/i.exec(head.bytes.toString('utf8'));
    const csp = m ? m[1] : '';
    if (csp && !/connect-src[^;]*\bwss:/.test(csp)) problems.push('html/00-head.html: CSP connect-src must allow wss: (Twitch/Kick chat, OBS)');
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
// Detached chapters cannot load renderer/src/, which is excluded from releases.
// Publish the same stylesheet alongside the other shared runtime assets.
const chapterCss = parts.find(part => part.rel === 'css/82-chapter-browser.css').bytes;
const chapterCssCurrent = () => fs.existsSync(CHAPTER_CSS) && fs.readFileSync(CHAPTER_CSS).equals(chapterCss);
function loadLazyParts() {
  if (!fs.existsSync(LAZY_SRC_DIR)) return [];
  return fs.readdirSync(LAZY_SRC_DIR).filter(f => f.endsWith('.js')).sort().map((name) => {
    const raw = fs.readFileSync(path.join(LAZY_SRC_DIR, name));
    const bytes = (raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) ? raw.subarray(3) : raw;
    try { new Function(bytes.toString('utf8')); } catch (e) {
      console.error('renderer lazy part is invalid:\n  lazy/' + name + ': ' + e.message);
      process.exit(1);
    }
    return { name, bytes, outFile: path.join(LAZY_OUT_DIR, name) };
  });
}
const lazyParts = loadLazyParts();
function staleLazyFiles() {
  if (!fs.existsSync(LAZY_OUT_DIR)) return [];
  const want = new Set(lazyParts.map(p => p.name));
  return fs.readdirSync(LAZY_OUT_DIR).filter(f => f.endsWith('.js') && !want.has(f));
}
const lazyPartsCurrent = () =>
  !staleLazyFiles().length &&
  lazyParts.every(p => fs.existsSync(p.outFile) && fs.readFileSync(p.outFile).equals(p.bytes));
const joined = Buffer.concat(parts.map(p => p.bytes));
const out = split(joined);
const headBundled = bundleHeadScripts(out.html);
const built = minifyInlineStyle(headBundled.html);
const headBundleCurrent = () => !headBundled.bundle || (fs.existsSync(HEAD_BUNDLE) && fs.readFileSync(HEAD_BUNDLE).equals(headBundled.bundle));
const curJs = () => (fs.existsSync(OUTPUT_JS) ? fs.readFileSync(OUTPUT_JS) : Buffer.alloc(0));

if (args[0] === '--check-editions') {
  // Both editions must load + validate (audit #11/D11): standard = manifest
  // minus the torrent entry, torrents = full manifest. Independent of which
  // edition the working tree currently renders.
  for (const edition of ['standard', 'torrents']) {
    const ep = loadParts(edition);
    validate(ep);
    const want = edition === 'standard' ? manifest.parts.filter(r => r !== 'js/175-torrent-entry.js') : manifest.parts;
    const got = ep.map(p => p.rel);
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      console.error('edition ' + edition + ': part list mismatch\n  want: ' + want.join(', ') + '\n  got:  ' + got.join(', '));
      process.exit(1);
    }
    console.log('edition ' + edition + ': ' + got.length + ' parts ok');
  }
  console.log('both editions valid');
  process.exit(0);
}

if (args[0] === '--check') {
  const current = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT) : Buffer.alloc(0);
  if (!current.equals(built) || !curJs().equals(out.js) || !chapterCssCurrent() || !lazyPartsCurrent() || !headBundleCurrent()) {
    console.error(manifest.output + ' does not match renderer/src/. Edit the parts in renderer/src/ ' +
      '(not index.html), then run: npm run build:renderer');
    process.exit(1);
  }
  console.log(manifest.output + ' is up to date (' + parts.length + ' parts, ' + lazyParts.length + ' lazy).');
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
if (!chapterCssCurrent()) {
  fs.mkdirSync(path.dirname(CHAPTER_CSS), { recursive: true });
  fs.writeFileSync(CHAPTER_CSS, chapterCss);
  console.log('built renderer/shared/chapter-browser.css from chapter styles.');
}
if (headBundled.bundle && !headBundleCurrent()) {
  fs.mkdirSync(path.dirname(HEAD_BUNDLE), { recursive: true });
  fs.writeFileSync(HEAD_BUNDLE, headBundled.bundle);
  console.log('built renderer/shared/head-bundle.js from ' + headBundled.count + ' shared scripts (' + headBundled.bundle.length + ' bytes).');
}
if (!lazyPartsCurrent()) {
  const stale = staleLazyFiles();
  for (const name of stale) fs.rmSync(path.join(LAZY_OUT_DIR, name), { force: true });
  if (lazyParts.length) {
    fs.mkdirSync(LAZY_OUT_DIR, { recursive: true });
    for (const p of lazyParts) {
      if (!fs.existsSync(p.outFile) || !fs.readFileSync(p.outFile).equals(p.bytes)) {
        fs.writeFileSync(p.outFile, p.bytes);
      }
    }
  }
  console.log('built ' + lazyParts.length + ' lazy module(s) into renderer/shared/lazy/' +
    (stale.length ? ' (removed ' + stale.length + ' stale)' : '') + '.');
}
fs.writeFileSync(STAMP, sha(both(built, out.js)) + '\n');
