'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path');
const {fileURLToPath}=require('node:url');
const {identity}=require('./transcription');
const MEDIA=/\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|mpg|mpeg|wmv|flv|ogv|3gp|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma|mka|ac3|dts)$/i;
const key=file=>process.platform==='win32'?file.toLowerCase():file;
function local(value){try{const file=/^file:/i.test(value)?fileURLToPath(value):value;return typeof file==='string'&&path.isAbsolute(file)&&MEDIA.test(file)?path.normalize(file):null;}catch(_){return null;}}
class MediaRelinks {
  constructor(file){this.file=file;this.data={links:{},known:{}};this.pending=new Set();this.writes=Promise.resolve();try{const data=JSON.parse(fs.readFileSync(file,'utf8'));for(const bucket of ['links','known'])if(data[bucket]&&typeof data[bucket]==='object'&&!Array.isArray(data[bucket]))this.data[bucket]=data[bucket];}catch(_){} }
  resolve(value){let file=local(value);if(!file)return value;const seen=new Set();while(this.data.links[key(file)]&&!seen.has(key(file))){seen.add(key(file));const next=local(this.data.links[key(file)].target);if(!next)break;file=next;}return file;}
  save(){const write=async()=>{await fsp.mkdir(path.dirname(this.file),{recursive:true});const temp=this.file+'.tmp';await fsp.writeFile(temp,JSON.stringify(this.data));await fsp.rename(temp,this.file);};this.writes=this.writes.catch(()=>{}).then(write);return this.writes;}
  async remember(value){const file=local(value);if(!file||this.pending.has(key(file))||this.data.known[key(file)])return;this.pending.add(key(file));try{const info=await identity(file);this.data.known[key(file)]={file,size:info.size,fingerprint:info.fingerprint};await this.save();}catch(_){}finally{this.pending.delete(key(file));}}
  async list(values){const out=[],seen=new Set();for(const value of values.slice(0,5000)){const file=local(value);if(!file||seen.has(key(file)))continue;seen.add(key(file));let exists=false;try{exists=(await fsp.stat(this.resolve(file))).isFile();}catch(_){}const link=this.data.links[key(file)];out.push({file,exists,target:link?.target||null,size:this.data.known[key(file)]?.size||null});}return out;}
  async scan(folder,values){
    const root=await fsp.realpath(folder);if(!(await fsp.stat(root)).isDirectory())throw Error('Choose a media folder.');const missing=(await this.list(values)).filter(item=>!item.exists),candidates=[],queue=[root],names=new Map(),sizes=new Map(),counts=new Map();let count=0,visited=0,skipped=0;
    for(const old of missing){const name=path.basename(old.file).toLowerCase();names.set(name,[...(names.get(name)||[]),old]);if(old.size)sizes.set(old.size,[...(sizes.get(old.size)||[]),old]);}
    while(queue.length&&visited<10000){const dir=queue.shift();let entries;try{entries=await fsp.opendir(dir);}catch(_){skipped++;continue;}for await(const item of entries){if(++visited>10000)break;if(item.isSymbolicLink())continue;const file=path.join(dir,item.name);if(item.isDirectory()){queue.push(file);continue;}if(!item.isFile()||!MEDIA.test(file))continue;count++;let stat;try{stat=await fsp.stat(file);}catch(_){continue;}const matches=new Set([...(names.get(item.name.toLowerCase())||[]),...(sizes.get(stat.size)||[])]);for(const old of matches){const n=counts.get(old.file)||0;if(n>=20)continue;counts.set(old.file,n+1);candidates.push({file:old.file,target:file,reason:old.size===stat.size?'Same size; review required':'Same name; review required',size:stat.size});}}}
    return {candidates,limited:visited>=10000||queue.length>0,scanned:count,skipped};
  }
  async forget(value){const file=local(value),previous=file&&this.data.links[key(file)];if(!previous)return false;delete this.data.links[key(file)];try{await this.save();}catch(error){this.data.links[key(file)]=previous;throw error;}return true;}
  async apply(original,replacement){
    const file=local(original),target=local(replacement);if(!file||!target)throw Error('Choose absolute media paths.');if(key(file)===key(target))throw Error('Choose a different replacement file.');
    try{if((await fsp.stat(this.resolve(file))).isFile())throw Error('The original file is available. Only missing media can be relinked.');}catch(error){if(error.code!=='ENOENT'&&error.code!=='ENOTDIR')throw error;}
    const info=await identity(target),known=this.data.known[key(file)];if(known&&(known.size!==info.size||known.fingerprint!==info.fingerprint))throw Error('The replacement does not match the saved file fingerprint. Choose the same recording.');
    if(key(this.resolve(target))===key(file)||this.data.links[key(target)])throw Error('Choose a physical file, not another relink.');
    const previous=this.data.links[key(file)];this.data.links[key(file)]={file,target,verified:!!known,at:Date.now()};try{await this.save();}catch(error){if(previous)this.data.links[key(file)]=previous;else delete this.data.links[key(file)];throw error;}
    return {file,target,verified:!!known};
  }
}
function register({ipcMain,app,dialog,BrowserWindow,isUIURL,transcripts}){
  const store=new MediaRelinks(path.join(app.getPath('userData'),'media-relinks.json'));
  ipcMain.handle('media-relinks',async(event,p={})=>{
    if(!isUIURL(event.senderFrame?.url||event.sender.getURL()))return {ok:false,error:'Deck window required.'};
    try{
      if(!p||typeof p!=='object')throw Error('Choose a media relink action.');
      if(p.action==='links')return {ok:true,links:Object.values(store.data.links)};
      const jobs=transcripts()?.jobs||[];for(const job of jobs){const file=local(job.file);if(file&&job.fingerprint&&job.size&&!store.data.known[key(file)])store.data.known[key(file)]={file,size:job.size,fingerprint:job.fingerprint};}
      const values=[...(Array.isArray(p.targets)?p.targets.filter(x=>typeof x==='string'):[]),...jobs.map(j=>j.file),...Object.values(store.data.links).map(link=>link.file)];
      if(p.action==='list')return {ok:true,items:await store.list(values)};
      if(p.action==='scan'){const picked=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'Find moved media in this folder',properties:['openDirectory']});if(picked.canceled)return {ok:false,canceled:true};return {ok:true,...await store.scan(picked.filePaths[0],values)};}
      if(p.action==='apply')return {ok:true,...await store.apply(p.file,p.target)};
      if(p.action==='forget')return {ok:await store.forget(p.file)};
      return {ok:false,error:'Unknown media relink action.'};
    }catch(error){return {ok:false,error:error.message};}
  });return store;
}
module.exports={MediaRelinks,register,local};
