'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const ROOT=path.resolve('.'),OUT=path.resolve('test/output/youtube-retry-release');
const read=file=>JSON.parse(fs.readFileSync(path.join(OUT,file),'utf8').replace(/^\uFEFF/,'')),sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const staged=read('staged-files.json'),promoted=read('promotion.json'),packages=read('final-package/packages.json');
const coreBytes=fs.readFileSync(path.join(OUT,'core-results.tap')),core=coreBytes.toString(coreBytes[0]===255&&coreBytes[1]===254?'utf16le':'utf8');assert.ok(/# pass 115\b/.test(core),'Core result must show 115 passes');assert.ok(/# fail 0\b/.test(core),'Core result must show zero failures');
assert.equal(promoted.promoted,true);let count=0;
for(const [folder,files]of Object.entries(staged))for(const file of files){assert.equal(sha(path.join(ROOT,'dist',folder,file.path)).toUpperCase(),file.sha256.toUpperCase(),folder+'/'+file.path);count++;}
const editions=[];
for(const [edition,folder,label]of [['standard','standard-arm64','Standard'],['torrents','arm64','Torrents']]){
 const stages=[];
 for(const phase of ['staged','final']){
  const results=read(edition+'/'+phase+'/results.json');assert.equal(results.complete,true);assert.equal(results.checks.length,98);assert.deepEqual(results.errors,[]);assert.ok(results.checks.every(check=>check.ok));
  for(const suite of ['youtube-retry','slot-start','preview-drop','chapter-strip','settings','vod-filters','playlists','queue-ads']){const runtime=read(edition+'/'+phase+'/'+suite+'/runtime.json');assert.equal(runtime.arch,'arm64');assert.equal(runtime.packaged,true);assert.equal(runtime.silent,true);assert.equal(runtime.exe.toLowerCase(),results.exe.toLowerCase());}
  stages.push({phase,passed:results.checks.length});
 }
 const executable=path.join(ROOT,'dist',folder,'win-arm64-unpacked','Deck-'+label+'-arm64.exe'),archive=path.join(path.dirname(executable),'resources/app.asar'),bytes=fs.readFileSync(executable),stat=fs.statSync(executable);
 assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(0x3c)+4),0xaa64);assert.equal(stat.size,226572288);
 const parity=packages.results.find(result=>result.edition===edition);assert.equal(parity.sha256,sha(executable));assert.equal(parity.asarSha256,sha(archive));
 editions.push({edition,path:executable,builtAt:new Date(stat.mtime).toLocaleString('sv-SE',{timeZone:'Asia/Kolkata'}).replace(' ','T')+'+05:30',bytes:stat.size,arch:'arm64',sha256:sha(executable),asarSha256:sha(archive),sourceParity:true,stages});
}
const result={at:new Date().toLocaleString('sv-SE',{timeZone:'Asia/Kolkata'}).replace(' ','T')+'+05:30',corePassed:115,packagedChecks:392,filesVerified:count,editions,rollback:'.rollback/standard-arm64.zip and torrents-arm64.zip',limits:['Public channel-result video filters inspect the latest loaded page; provider availability and pagination remain visible.','Unbounded live/unknown queue lengths display At most unknown.','Public YouTube playlist reads expose truncation/partial warnings; no private account was changed.']};
fs.writeFileSync(path.join(OUT,'release-verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
