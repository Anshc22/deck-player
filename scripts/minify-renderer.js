// Packaged builds: renderer/deck.min.js = renderer/deck.js without comments and
// whitespace. The local server serves it instead of deck.js when the app is
// packaged (main.js serveStatic); development runs keep the readable file so
// stack traces still map with `build-renderer.js --where deck.js:N`.
//
// Identifiers are NOT renamed: parts read function names (deckHookable,
// palette registries) and some code inspects Function#toString.
'use strict';
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'renderer', 'deck.js');
const OUT = path.join(ROOT, 'renderer', 'deck.min.js');

const code = fs.readFileSync(SRC, 'utf8');
const out = esbuild.transformSync(code, {
  loader: 'js',
  minifyWhitespace: true,
  minifySyntax: true,
  minifyIdentifiers: false,
  keepNames: true,
  legalComments: 'none',
  charset: 'utf8',
  target: 'chrome120'
});
// The result must still parse as a script before it can ship.
new Function(out.code);
fs.writeFileSync(OUT, out.code);
console.log('minify-renderer: deck.min.js ' + Math.round(out.code.length / 1024) + ' KB (from ' + Math.round(code.length / 1024) + ' KB)');
