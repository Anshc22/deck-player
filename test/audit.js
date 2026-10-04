// Static audit for Deck: cross-checks renderer markup/CSS/JS against each
// other and against the preload/main IPC surface. Reports only.
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
// The build moves the app script to deck.js; audit the page as one document.
const deckJs = path.join(root, 'renderer', 'deck.js');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8')
  .replace('<script src="deck.js"></script>', () => '<script>' + (fs.existsSync(deckJs) ? fs.readFileSync(deckJs, 'utf8') : '') + '</script>');
const mainSrc = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preloadSrc = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

const findings = [];
const add = (kind, msg, extra) => findings.push({ kind, msg, extra });

// ---------- split the single-file renderer ----------
const styleOpen = html.indexOf('<style>');
const styleClose = html.indexOf('</style>');
const css = html.slice(styleOpen, styleClose);

const scriptRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let js = '';
let m;
while ((m = scriptRe.exec(html))) js += m[1] + '\n';

const markup = html.slice(0, styleOpen) + html.slice(styleClose, html.indexOf('<body')) +
  html.slice(html.indexOf('<body')).replace(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, '');

const lineOf = (idx) => html.slice(0, idx).split('\n').length;

// ---------- 1. duplicate ids ----------
const ids = [];
const idRe = /\sid=["']([^"']+)["']/g;
while ((m = idRe.exec(markup))) ids.push({ id: m[1], line: lineOf(m.index) });
const idCount = new Map();
ids.forEach(({ id }) => idCount.set(id, (idCount.get(id) || 0) + 1));
idCount.forEach((n, id) => {
  if (n > 1) add('dup-id', `id="${id}" appears ${n}x`, ids.filter(i => i.id === id).map(i => i.line));
});
// ids created by JS-built markup (modals, walls, rows) count as existing
const dynamicIds = new Set();
const dynIdRe = /\sid=\\?["']([A-Za-z0-9_-]+)\\?["']/g;
while ((m = dynIdRe.exec(js))) dynamicIds.add(m[1]);
const assignedIdRe = /\.id\s*=\s*['"]([A-Za-z0-9_-]+)['"]/g;
while ((m = assignedIdRe.exec(js))) dynamicIds.add(m[1]);
const idSet = new Set([...ids.map(i => i.id), ...dynamicIds]);

// ---------- 2. DOM references that do not exist ----------
const getByIdRe = /(?:getElementById|byId)\s*\(\s*['"]([^'"]+)['"]/g;
const missingIds = new Set();
while ((m = getByIdRe.exec(js))) if (!idSet.has(m[1])) missingIds.add(m[1]);
missingIds.forEach(id => add('missing-id', `JS references #${id} which is not in the markup or JS-built markup`));

const qsIdRe = /querySelector(?:All)?\s*\(\s*['"]#([A-Za-z0-9_-]+)['"]/g;
while ((m = qsIdRe.exec(js))) {
  if (!idSet.has(m[1])) add('missing-id', `querySelector('#${m[1]}') has no matching element`);
}

// ---------- 3. duplicate function declarations in renderer JS ----------
const fns = new Map();
const fnRe = /^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm;
while ((m = fnRe.exec(js))) {
  if (!fns.has(m[1])) fns.set(m[1], []);
  fns.get(m[1]).push(m.index);
}
fns.forEach((idx, name) => { if (idx.length > 1) add('dup-fn', `function ${name} declared ${idx.length}x`); });
const fnNames = new Set(fns.keys());

// ---------- 4. inline handler references to undefined globals ----------
const inlineRe = /\son(?:click|change|input|keydown|focus|blur|submit|mouseenter|mouseleave)=["']([^"']*)["']/gi;
const callRe = /([A-Za-z_$][\w$]*)\s*\(/g;
const builtins = new Set(['if', 'for', 'while', 'switch', 'return', 'Number', 'String', 'Boolean', 'Array', 'Object', 'JSON', 'parseInt', 'parseFloat', 'isNaN', 'Math', 'Date', 'RegExp', 'Set', 'Map', 'Promise', 'encodeURIComponent', 'decodeURIComponent', 'alert', 'confirm', 'prompt', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Error']);
while ((m = inlineRe.exec(markup))) {
  callRe.lastIndex = 0;
  let c;
  while ((c = callRe.exec(m[1]))) {
    const name = c[1];
    if (builtins.has(name) || fnNames.has(name)) continue;
    if (new RegExp(`(?:var|let|const|window\\.)\\s*${name}\\b`).test(js)) continue;
    add('undef-handler', `inline handler calls ${name}() which is not declared`);
  }
}

// ---------- 5. CSS classes defined vs used ----------
const cssClassRe = /\.(-?[_a-zA-Z][\w-]*)/g;
const definedClasses = new Set();
while ((m = cssClassRe.exec(css))) definedClasses.add(m[1]);

const classValueRe = /class(?:Name)?\s*[:=]\s*['"`]([^'"`]+)['"`]/g;
const classListRe = /classList\.(?:add|remove|toggle)\(\s*['"]([^'"]+)['"]/g;
const usedClasses = new Set();
const harvest = (str) => {
  classValueRe.lastIndex = 0;
  classListRe.lastIndex = 0;
  let c;
  while ((c = classValueRe.exec(str))) c[1].split(/\s+/).forEach(x => usedClasses.add(x));
  while ((c = classListRe.exec(str))) c[1].split(/\s+/).forEach(x => usedClasses.add(x));
};
harvest(markup);
harvest(js);

// classes referenced indirectly (arrays of theme names, template-built names)
const referenced = (name) => usedClasses.has(name) || markup.includes(name) ||
  new RegExp(`['"\`][^'"\`]*\\b${name.replace(/-/g, '\\-')}\\b`).test(js);

[...definedClasses].forEach(c => {
  if (referenced(c)) return;
  add('unused-css', `.${c} defined in CSS but never used`);
});

[...usedClasses].forEach(c => {
  if (!c || definedClasses.has(c)) return;
  if (/^(deck|nv|sp|wd|ws)-?$/.test(c)) return;
  add('undef-css', `.${c} used but not defined in CSS`);
});

// ---------- 6. IPC surface: preload <-> main ----------
const preloadApi = new Set();
const bridgeBody = preloadSrc.slice(preloadSrc.indexOf('exposeInMainWorld'));
const apiKeyRe = /^\s*([A-Za-z_$][\w$]*)\s*:/gm;
while ((m = apiKeyRe.exec(bridgeBody))) preloadApi.add(m[1]);

const preloadChannels = new Set();
const chanRe = /ipcRenderer\.(?:invoke|send)\(\s*['"]([^'"]+)['"]/g;
while ((m = chanRe.exec(preloadSrc))) preloadChannels.add(m[1]);

const mainHandles = new Set();
const handleRe = /ipcMain\.(?:handle|on)\(\s*['"]([^'"]+)['"]/g;
while ((m = handleRe.exec(mainSrc))) mainHandles.add(m[1]);

[...preloadChannels].filter(c => !mainHandles.has(c))
  .forEach(c => add('missing-ipc', `preload uses '${c}' but main.js never handles it`));

const badApi = new Set();
const deckCallRe = /(?:window\.)?deck\.([A-Za-z_$][\w$]*)\s*\(/g;
while ((m = deckCallRe.exec(js))) if (!preloadApi.has(m[1])) badApi.add(m[1]);
badApi.forEach(a => add('missing-bridge', `renderer calls deck.${a}() but preload does not expose it`));

// ---------- 7. accessibility quick wins ----------
(markup.match(/<img(?![^>]*\balt=)[^>]*>/gi) || []).forEach(t =>
  add('a11y', `<img> without alt: ${t.slice(0, 70)}`));

const btnNoLabel = markup.match(/<button[^>]*>\s*(?:<img[^>]*>|[✕×↻⇄⛶⚙🔈🔇])?\s*<\/button>/gi) || [];
if (btnNoLabel.length) add('a11y', `${btnNoLabel.length} icon-only <button> with no aria-label/title`);

const positiveTab = markup.match(/tabindex=["']([1-9]\d*)["']/gi) || [];
if (positiveTab.length) add('a11y', `${positiveTab.length} positive tabindex values (breaks natural tab order)`);

// ---------- 8. design smells ----------
const inlineStyles = (markup.match(/\sstyle=["'][^"']+["']/gi) || []).length;
if (inlineStyles > 40) add('design', `${inlineStyles} inline style= attributes in markup`);

const bangs = (css.match(/!important/g) || []).length;
if (bangs > 40) add('design', `${bangs} !important declarations in CSS`);

const zs = [...css.matchAll(/z-index:\s*(-?\d+)/g)].map(x => Number(x[1]));
if (new Set(zs).size > 14) add('design', `${new Set(zs).size} distinct z-index values: ${[...new Set(zs)].sort((a, b) => a - b).join(', ')}`);

const declaredVars = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(x => x[1]));
[...new Set([...html.matchAll(/var\((--[\w-]+)/g)].map(x => x[1]))]
  .filter(v => !declaredVars.has(v)).forEach(v => add('css-var', `var(${v}) used but never declared`));

// ---------- 9. syntax ----------
try { new Function(js); } catch (e) { add('syntax', `renderer JS does not parse: ${e.message}`); }

// ---------- report ----------
const byKind = findings.reduce((a, f) => { (a[f.kind] = a[f.kind] || []).push(f); return a; }, {});
for (const kind of Object.keys(byKind).sort()) {
  console.log(`\n=== ${kind} (${byKind[kind].length}) ===`);
  byKind[kind].slice(0, 45).forEach(f =>
    console.log(`  - ${f.msg}${f.extra ? '  [lines ' + f.extra.join(', ') + ']' : ''}`));
  if (byKind[kind].length > 45) console.log(`  ... ${byKind[kind].length - 45} more`);
}
console.log(`\nTotal findings: ${findings.length}`);
