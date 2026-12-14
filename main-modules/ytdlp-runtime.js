'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const exec=promisify(execFile),cache=new Map();
const isYoutube=url=>{try{return /(^|\.)(youtube\.com|youtu\.be)$/.test(new URL(url).hostname);}catch(_){return false;}};
async function find(dir){
  const own=path.join(dir,process.platform==='win32'?'deno.exe':'deno');
  for(const command of [own,'deno','node']){
    if(command===own&&!fs.existsSync(own))continue;
    try{
      const {stdout}=await exec(command,command==='node'?['-p','JSON.stringify({version:process.versions.node,path:process.execPath})']:['--version'],{windowsHide:true,timeout:5000});
      if(command==='node'){const info=JSON.parse(stdout);if(+info.version.split('.')[0]>=22)return {name:'node',path:info.path};}
      else {const version=/deno (\d+)\.(\d+)/.exec(stdout);if(version&&(+version[1]>2||+version[1]===2&&+version[2]>=3))return {name:'deno',path:command};}
    }catch(_){}
  }
  return null;
}
async function argsFor(url,dir){
  if(!isYoutube(url))return [];
  if(!cache.has(dir))cache.set(dir,find(dir));
  const runtime=await cache.get(dir);
  if(!runtime)cache.delete(dir);
  // yt-dlp enables Deno by default; Node needs explicit activation. The EJS
  // download is from yt-dlp's own repository, for pip installs without EJS.
  return [...(runtime?['--js-runtimes',runtime.name+':'+runtime.path]:[]),'--remote-components','ejs:github'];
}
async function ensure(dir){
  cache.delete(dir);const existing=await find(dir);if(existing)return existing;
  const platform={win32:'pc-windows-msvc',darwin:'apple-darwin',linux:'unknown-linux-gnu'}[process.platform];
  const arch={x64:'x86_64',arm64:'aarch64'}[process.arch];
  if(!platform||!arch)throw Error('Install Node.js 22 or newer, then retry the video helper setup.');
  const name='deno-'+arch+'-'+platform+'.zip',headers={'User-Agent':'Deck-video-helper'};
  const release=await fetch('https://api.github.com/repos/denoland/deno/releases/latest',{headers,signal:AbortSignal.timeout(30000)});
  if(!release.ok)throw Error('Could not check the JavaScript runtime download. Retry helper setup.');
  const asset=(await release.json()).assets?.find(a=>a.name===name);
  if(!asset||!/^sha256:[a-f0-9]{64}$/i.test(asset.digest||''))throw Error('No verified JavaScript runtime is available for this system. Install Node.js 22 or newer and retry.');
  const response=await fetch(asset.browser_download_url,{headers,signal:AbortSignal.timeout(180000)});
  if(!response.ok)throw Error('The JavaScript runtime download failed. Retry helper setup.');
  const buffer=Buffer.from(await response.arrayBuffer());
  if(crypto.createHash('sha256').update(buffer).digest('hex')!==asset.digest.slice(7).toLowerCase())throw Error('The JavaScript runtime failed verification. Retry helper setup.');
  const filename=process.platform==='win32'?'deno.exe':'deno';
  const entry=new (require('adm-zip'))(buffer).getEntries().find(e=>!e.isDirectory&&e.entryName===filename);
  if(!entry)throw Error('The runtime archive is incomplete. Retry helper setup.');
  await fs.promises.mkdir(dir,{recursive:true});const destination=path.join(dir,filename),temp=destination+'.part';
  try{await fs.promises.writeFile(temp,entry.getData(),{mode:0o755});await fs.promises.rename(temp,destination);}finally{await fs.promises.rm(temp,{force:true}).catch(()=>{});}
  cache.delete(dir);return {name:'deno',path:destination};
}
const extractionIssue=error=>/no (?:video )?formats|requested format|javascript|js runtime|challenge|signature|nsig|unrecognized (?:option|arguments)/i.test(String(error?.message||error));
function explain(error){
  const raw=String(error?.message||error),line=raw.split(/\r?\n/).filter(l=>/ERROR/.test(l)).pop()||raw;
  if(/not (?:yet )?started|will begin|premiere|upcoming|scheduled/i.test(line))return 'This stream has not started yet. Retry after it goes live.';
  if(/private|members.only|sign in|bot|age.restricted|login required/i.test(line))return 'YouTube needs access to this video. Sign in to YouTube in a Deck player, then retry.';
  if(extractionIssue(line))return 'YouTube did not provide playable audio. Use Repair video helper, then retry. If the stream is scheduled, wait until it starts.';
  return 'Could not get audio: '+line.replace(/^.*?ERROR:\s*/,'').replace(/^\[[^\]]+\]\s*/,'').replace(/;\s*please report[\s\S]*/i,'').replace(/https?:\/\/\S+/g,'').slice(0,220)+'. Retry or check that the video plays on YouTube.';
}
module.exports={argsFor,ensure,find,isYoutube,extractionIssue,explain};
