'use strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = []; // main process: vm.Script syntax gate
const rendererFiles = []; // renderer parts: new Function gate (matches build-renderer validate())
function add(list, file) {
  if (fs.existsSync(file) && fs.statSync(file).isFile()) list.push(file);
}
add(files, path.join(root, 'main.js'));
const modulesDir = path.join(root, 'main-modules');
if (fs.existsSync(modulesDir)) {
  for (const name of fs.readdirSync(modulesDir).sort()) {
    if (name.endsWith('.js')) add(files, path.join(modulesDir, name));
  }
}
for (const name of fs.readdirSync(root).sort()) {
  if (/^preload.*\.js$/.test(name)) add(files, path.join(root, name));
}
for (const dir of ['renderer/src/js', 'renderer/src/lazy']) {
  const d = path.join(root, dir);
  if (!fs.existsSync(d)) continue;
  for (const name of fs.readdirSync(d).sort()) {
    if (name.endsWith('.js')) add(rendererFiles, path.join(d, name));
  }
}

// Warning-only scan: innerHTML builds concatenating a bare member/index
// expression. Escaping is convention-based today (escHtml is used widely);
// this lists sites a reviewer should eyeball. It is deliberately not a hard
// fail: nested escHtml(...) calls and internal constants false-positive.
const CALL_METHODS = new Set(['map', 'join', 'filter', 'flatMap', 'slice', 'forEach', 'replace', 'split', 'trim', 'toLowerCase', 'toUpperCase', 'toFixed', 'round', 'floor', 'ceil', 'max', 'min', 'keys', 'has', 'indexOf', 'includes', 'startsWith', 'endsWith', 'test', 'exec', 'match']);
const SAFE_PREFIXES = ['escHtml(', 'esc(', 'subEsc(', 'String(', 'Number(', 'encodeURIComponent(', 'deckPlatSvg(', 'deckIcon(', 'deckAvatarTag(', 'deckContentTag(', 'hsTopicIconHtml('];
function extractInnerHtmlRhs(lines, startIdx) {
  const line = lines[startIdx];
  const pos = line.indexOf('.innerHTML');
  if (pos < 0) return '';
  const eq = line.indexOf('=', pos + 10);
  if (eq < 0 || line[eq + 1] === '=') return '';
  const seg = line.slice(eq + 1) + '\n' + lines.slice(startIdx + 1, startIdx + 3).join('\n');
  // Stop at the first statement-terminating semicolon outside quotes/parens.
  let quote = '', esc = false, depth = 0;
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i];
    if (esc) { esc = false; continue; }
    if (quote) {
      if (ch === '\\') esc = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) return seg.slice(0, i);
  }
  return seg;
}
function innerHtmlSuspects(file, text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const re = /\+\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])+)/g;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('.innerHTML')) continue;
    const seg = extractInnerHtmlRhs(lines, i);
    if (!seg) continue;
    for (const m of seg.matchAll(re)) {
      const expr = m[1];
      const last = expr.split('.').pop().replace(/\[.*$/, '');
      if (CALL_METHODS.has(last) || last === 'length' || last === 'size') continue;
      const before = seg.slice(Math.max(0, m.index - 80), m.index);
      if (SAFE_PREFIXES.some(p => before.includes(p))) continue;
      out.push(path.relative(root, file) + ':' + (i + 1) + ' ' + expr);
    }
  }
  return out;
}

let failures = 0;
for (const file of files) {
  try {
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
  } catch (error) {
    failures++;
    console.error(`${path.relative(root, file)}: ${error && error.message ? error.message : error}`);
  }
}
for (const file of rendererFiles) {
  if (/iife-(open|close)\.js$/.test(file)) continue; // join fragments; build-renderer exempts them too
  try {
    new Function(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    failures++;
    console.error(`${path.relative(root, file)}: ${error && error.message ? error.message : error}`);
  }
}
if (failures) {
  console.error(`lint: ${failures} file(s) failed`);
  process.exit(1);
}
const suspects = [];
for (const file of rendererFiles) suspects.push(...innerHtmlSuspects(file, fs.readFileSync(file, 'utf8')));
console.log(`lint: ${files.length + rendererFiles.length}/${files.length + rendererFiles.length} files ok`);
if (suspects.length) {
  console.log(`lint: warning - ${suspects.length} innerHTML concatenation site(s) without an escaping helper in prefix (review):`);
  for (const s of suspects.slice(0, 25)) console.log('  ' + s);
}
