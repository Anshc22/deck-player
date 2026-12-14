'use strict';
// Read-only guard: exactly one launch copy per edition in this checkout.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),expected=[
  'dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe',
  'dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe'
];
const found=[];
function visit(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
  if(entry.isSymbolicLink()||entry.isDirectory()&&['node_modules','.git'].includes(entry.name))continue;
  const full=path.join(dir,entry.name);
  if(entry.isDirectory())visit(full);
  else if(entry.isFile()&&/deck.*\.exe$/i.test(entry.name))found.push(path.relative(root,full).replace(/\\/g,'/'));
}}
visit(root);
const extra=found.filter(file=>!expected.includes(file)),missing=expected.filter(file=>!found.includes(file));
if(extra.length||missing.length){for(const file of extra)console.error('EXTRA '+file);for(const file of missing)console.error('MISSING '+file);process.exitCode=1;}
else console.log('PASS exactly two Deck executables: one Standard and one Torrents.');
for(const file of found)console.log(file);
