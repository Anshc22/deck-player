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
const CALL_METHODS = new Set(['map', 'join', 'filter', 'flatMap', 'slice', 'forEach', 'replace', 'split', 'trim', 'toLowerCase', 'toUpperCase', 'toFixed', 'round', 'indexOf', 'includes', 'startsWith', 'endsWith', 'test', 'exec', 'match']);
const SAFE_PREFIXES = ['escHtml(', 'esc(', 'String(', 'Number(', 'encodeURIComponent(', 'deckPlatSvg(', 'deckIcon(', 'deckAvatarTag(', 'deckContentTag(', 'hsTopicIconHtml('];
function innerHtmlSuspects(file, text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  const re = /\+\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\[[^\]]+\])+)/g;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes('.innerHTML')) continue;
    const seg = lines.slice(i, i + 3).join('\n');
    for (const m of seg.matchAll(re)) {
      const expr = m[1];
      const last = expr.split('.').pop().replace(/\[.*$/, '');
      if (CALL_METHODS.has(last) || last === 'length' || last === 'size') continue;
      const before = seg.slice(Math.max(0, m.index - 60), m.index);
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
