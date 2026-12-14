// One-time theme pass: hard-coded text greys, the default accent (#ffb64a),
// the default red (#ff5a36) and the dark overlay surfaces become theme
// variables, so Settings → Appearance (theme + accent) reaches all of them.
// Usage: node scripts/theme-pass.js [--dry]
'use strict';
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', 'renderer', 'src');
const dry = process.argv.includes('--dry');

const TEXT = ['#e9e7e0', '#e8ecf2', '#cfd4dc', '#c3cad4', '#b8c0cc', '#e8e8e8'];
const DIM = ['#8b93a1', '#8792a0', '#9aa3b0', '#8a94a3', '#818c9b', '#7b8795', '#9aa3b2'];
const FAINT = ['#576072'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (list) => list.map(esc).join('|');

function pct(a) { return Math.round(parseFloat(a) * 100) + '%'; }
const rules = [
  // text colours (only the `color:` property — never backgrounds)
  [new RegExp('((?:^|[;{\\s"\'])color\\s*:\\s*)(' + alt(TEXT) + ')\\b', 'gi'), (m, p) => p + 'var(--text)'],
  [new RegExp('((?:^|[;{\\s"\'])color\\s*:\\s*)(' + alt(DIM) + ')\\b', 'gi'), (m, p) => p + 'var(--text-dim)'],
  [new RegExp('((?:^|[;{\\s"\'])color\\s*:\\s*)(' + alt(FAINT) + ')\\b', 'gi'), (m, p) => p + 'var(--text-faint)'],
  // accent + red
  [/rgba\(\s*255\s*,\s*182\s*,\s*74\s*,\s*([\d.]+)\s*\)/gi, (m, a) => 'color-mix(in srgb, var(--focus) ' + pct(a) + ', transparent)'],
  [/rgba\(\s*255\s*,\s*90\s*,\s*54\s*,\s*([\d.]+)\s*\)/gi, (m, a) => 'color-mix(in srgb, var(--tally) ' + pct(a) + ', transparent)'],
  [/#ffb64a\b/gi, () => 'var(--focus)'],
  [/#ff5a36\b/gi, () => 'var(--tally)'],
  // dark overlay surfaces (slot chrome, pills, popovers) → theme surface
  [/rgba\(\s*12\s*,\s*14\s*,\s*18\s*,\s*([\d.]+)\s*\)/gi, (m, a) => 'color-mix(in srgb, var(--bg-raised) ' + pct(a) + ', transparent)'],
  [/rgba\(\s*10\s*,\s*12\s*,\s*16\s*,\s*([\d.]+)\s*\)/gi, (m, a) => 'color-mix(in srgb, var(--bg-raised) ' + pct(a) + ', transparent)'],
  // tooltip bubble + scrollbars
  [/background:\s*#1a1f28\b/gi, () => 'background: var(--bg-raised)'],
  [/(scrollbar-color:\s*)#2a3038/gi, (m, p) => p + 'var(--line)'],
  [/(::-webkit-scrollbar-thumb\s*\{\s*background:\s*)#2a3038/gi, (m, p) => p + 'var(--line)'],
  [/(::-webkit-scrollbar-thumb:hover\s*\{\s*background:\s*)#454e5a/gi, (m, p) => p + 'var(--text-faint)'],
  [/(border-color:\s*)#454e5a/gi, (m, p) => p + 'var(--text-faint)']
];
// Declarations that must keep their literal (the variables themselves).
const KEEP = [/^\s*:root\s*\{/, /^\s*html\.[a-z-]+\s*\{[^}]*--/, /--(text|text-dim|focus|tally)\s*:/];

let total = 0;
const report = [];
function pass(file) {
  const full = path.join(SRC, file);
  const src = fs.readFileSync(full, 'utf8');
  const lines = src.split(/(\r?\n)/);
  let n = 0;
  for (let i = 0; i < lines.length; i += 2) {
    let line = lines[i];
    if (KEEP.some(k => k.test(line))) continue;
    // JS: only inside style strings / cssText / innerHTML style="…"
    if (file.endsWith('.js') && !/style|cssText|color:/.test(line)) continue;
    const before = line;
    rules.forEach(([re, fn]) => { line = line.replace(re, fn); });
    if (line !== before) { n++; lines[i] = line; }
  }
  if (n) {
    report.push(file + ': ' + n + ' line(s)');
    total += n;
    if (!dry) fs.writeFileSync(full, lines.join(''));
  }
}
fs.readdirSync(path.join(SRC, 'css')).filter(f => /^0[1-8].*\.css$/.test(f)).forEach(f => pass('css/' + f));
fs.readdirSync(path.join(SRC, 'js')).filter(f => f.endsWith('.js')).forEach(f => pass('js/' + f));
// HTML is not touched: attribute values (e.g. <input type=color value>) need literals.
console.log(report.join('\n'));
console.log((dry ? '[dry] ' : '') + total + ' line(s) changed');
