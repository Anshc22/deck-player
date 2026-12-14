'use strict';
// Complete byte-verified snapshots without duplicating unchanged immutable
// backup files. Never link the live profile: a later browser write must not
// modify either snapshot. Call only after closing the real app normally.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const under=(root,file)=>{const rel=path.relative(root,file);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);};
async function sha(file){const hash=crypto.createHash('sha256');for await(const block of fs.createReadStream(file))hash.update(block);return hash.digest('hex');}
function inventory(root){const files=[],skipped=[];function visit(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(!under(root,file))throw Error('Snapshot path escaped its root');const stat=fs.lstatSync(file);if(stat.isSymbolicLink()){skipped.push(path.relative(root,file));continue;}if(stat.isDirectory())visit(file);else if(stat.isFile())files.push({relative:path.relative(root,file),bytes:stat.size,mtimeMs:stat.mtimeMs});}}visit(root);return {files,skipped};}
async function snapshot({source,previous,destination,manifest,progress=()=>{}}){
  source=fs.realpathSync(source);previous=fs.realpathSync(previous);destination=path.resolve(destination);manifest=path.resolve(manifest);
  if(source===previous||source===destination||previous===destination||under(source,destination)||under(previous,destination)||under(destination,source)||under(destination,previous))throw Error('Live profile, previous snapshot and destination must be separate directories.');
  if(fs.existsSync(destination)||fs.existsSync(manifest))throw Error('Snapshot output already exists; refusing to overwrite immutable files.');
  const parent=fs.realpathSync(path.dirname(destination));if(path.join(parent,path.basename(destination))!==destination)throw Error('Snapshot destination parent must be a real directory.');
  const before=inventory(source),result={source,previous,destination,startedAt:new Date().toISOString(),complete:false,files:[],skipped:before.skipped,reusedFiles:0,reusedBytes:0,copiedFiles:0,copiedBytes:0};
  fs.mkdirSync(destination);
  for(const entry of before.files){
    const live=path.join(source,entry.relative),old=path.join(previous,entry.relative),target=path.join(destination,entry.relative);if(!under(destination,target))throw Error('Invalid snapshot member');fs.mkdirSync(path.dirname(target),{recursive:true});
    const hash=await sha(live);let linked=false;
    if(fs.existsSync(old)){const stat=fs.lstatSync(old),liveStat=fs.statSync(live),resolvedOld=fs.realpathSync(old);if(stat.isFile()&&!stat.isSymbolicLink()&&under(previous,resolvedOld)&&!under(source,resolvedOld)&&!(stat.dev===liveStat.dev&&stat.ino===liveStat.ino)&&stat.size===entry.bytes&&Math.abs(stat.mtimeMs-entry.mtimeMs)<2&&await sha(old)===hash){fs.linkSync(old,target);linked=true;}}
    if(linked){result.reusedFiles++;result.reusedBytes+=entry.bytes;}else{fs.copyFileSync(live,target,fs.constants.COPYFILE_EXCL);fs.utimesSync(target,fs.statSync(live).atime,new Date(entry.mtimeMs));result.copiedFiles++;result.copiedBytes+=entry.bytes;}
    if(await sha(target)!==hash)throw Error('Snapshot verification failed for '+entry.relative);result.files.push({...entry,sha256:hash,reused:linked});
    if(result.files.length%500===0)progress({files:result.files.length,total:before.files.length,copiedBytes:result.copiedBytes,reusedBytes:result.reusedBytes});
  }
  const after=inventory(source);if(JSON.stringify(after.files)!==JSON.stringify(before.files))throw Error('The live profile changed during backup. Keep the app closed and create a fresh snapshot.');
  for(const entry of result.files)if(await sha(path.join(source,entry.relative))!==entry.sha256)throw Error('The live profile changed during verification: '+entry.relative);
  result.complete=true;result.completedAt=new Date().toISOString();fs.writeFileSync(manifest,JSON.stringify(result,null,2),{flag:'wx'});return result;
}
module.exports={snapshot};
if(require.main===module){const [source,previous,destination,manifest]=process.argv.slice(2);if(!manifest)throw Error('Usage: node snapshot-deck-profile.js <closed live profile> <immutable previous backup> <new destination> <manifest>');const workspace=fs.realpathSync(path.resolve(__dirname,'..')),allowed=path.join(workspace,'test','output');for(const file of [previous,destination,manifest])if(!under(allowed,path.resolve(file)))throw Error('Backup and evidence paths must stay under workspace test/output');snapshot({source,previous,destination,manifest,progress:value=>console.log(JSON.stringify(value))}).then(result=>console.log(JSON.stringify({complete:result.complete,files:result.files.length,reusedFiles:result.reusedFiles,copiedFiles:result.copiedFiles,reusedBytes:result.reusedBytes,copiedBytes:result.copiedBytes}))).catch(error=>{console.error(error);process.exitCode=1;});}
