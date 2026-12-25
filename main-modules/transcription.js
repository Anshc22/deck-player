'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
const {EventEmitter}=require('node:events');
const engine=require('./transcription-engine');
const {translateSegments}=require('./transcription-translation');
const videoRuntime=require('./ytdlp-runtime');
const stateMachine=require('../renderer/shared/state-machine');
const machineCatalog=require('../renderer/shared/state-machine-catalog');
const ACTIVE=new Set(['queued','preparing','transcribing']);
const MEDIA=/\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|mts|mpg|mpeg|wmv|flv|ogv|3gp|mp3|m4a|m4b|aac|flac|ogg|oga|opus|wav|wma|mka|ac3|dts)$/i;
// Offline Whisper is memory-bandwidth bound: a few processes sharing the cores
// beat one process with every thread. AI sections are network bound.
const CORES=Math.max(1,os.availableParallelism?.()||os.cpus().length||1);
const LIMITS={offline:Math.min(3,Math.max(1,Math.floor(CORES/4))),ai:3};
// Queue order: higher priority first, then oldest first.
const safePriority=value=>Math.max(-1,Math.min(1,Math.round(Number(value)||0)));
const queueOrder=(a,b)=>(b.priority||0)-(a.priority||0)||a.createdAt-b.createdAt;
const safeName=value=>String(value||'').replace(/[\\/:*?"<>|\x00-\x1f]+/g,' ').trim().slice(0,120);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const safeLanguage=value=>/^(auto|[a-z]{2,3}(?:-[A-Za-z]{2,4})?)$/.test(String(value||''))?String(value):'auto';
async function identity(file){
  const stat=await fsp.stat(file);if(!stat.isFile()||!stat.size)throw Error('Choose a non-empty audio or video file.');
  const handle=await fsp.open(file,'r'),digest=crypto.createHash('sha256');digest.update(String(stat.size));
  try{for(const position of new Set([0,Math.max(0,Math.floor(stat.size/2)-32768),Math.max(0,stat.size-65536)])){const buffer=Buffer.alloc(Math.min(65536,stat.size-position));const {bytesRead}=await handle.read(buffer,0,buffer.length,position);digest.update(buffer.subarray(0,bytesRead));}}finally{await handle.close();}
  const fingerprint=digest.digest('hex');return {fingerprint,size:stat.size,mtime:Math.round(stat.mtimeMs),key:hash(fingerprint+'|'+Math.round(stat.mtimeMs))};
}
function wavSilent(buffer){
  if(buffer.toString('ascii',0,4)!=='RIFF')return false;let at=12;
  while(at+8<=buffer.length){const length=buffer.readUInt32LE(at+4);if(buffer.toString('ascii',at,at+4)==='data'){let peak=0,sum=0,n=0;for(let i=at+8;i+1<Math.min(buffer.length,at+8+length);i+=2){const x=buffer.readInt16LE(i);peak=Math.max(peak,Math.abs(x));sum+=x*x;n++;}return !n||(peak<50&&Math.sqrt(sum/n)<10);}at+=8+length+(length%2);}
  return false;
}
function mergeSegments(existing,incoming,nominalStart){
  const result=existing.slice();
  for(const raw of incoming){
    if(raw.t+raw.d<=nominalStart+0.01&&nominalStart>0)continue;
    const cue={...raw},previous=result[result.length-1];
    if(previous&&cue.t<previous.t+previous.d+1){
      const a=previous.text.trim().split(/\s+/),b=cue.text.trim().split(/\s+/),clean=x=>x.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
      let common=0;for(let n=1;n<=Math.min(20,a.length,b.length);n++)if(a.slice(-n).map(clean).join(' ')==b.slice(0,n).map(clean).join(' '))common=n;
      if(common>=2){cue.text=b.slice(common).join(' ');delete cue.words;delete cue.wordTiming;if(!cue.text)continue;}
      if(clean(previous.text)===clean(cue.text))continue;
    }
    const end=cue.t+cue.d;cue.t=Math.max(cue.t,nominalStart);cue.d=end-cue.t;if(cue.words)cue.words=cue.words.filter(w=>w.t>=cue.t&&w.t+w.d<=end+.01);if(cue.d>0)result.push(cue);
  }
  return result.sort((a,b)=>a.t-b.t);
}
function formatTime(value,separator){const ms=Math.max(0,Math.round(value*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms/60000)%60,s=Math.floor(ms/1000)%60;return [h,m,s].map(n=>String(n).padStart(2,'0')).join(':')+separator+String(ms%1000).padStart(3,'0');}
function exportText(segments,format){
  if(format==='txt')return segments.map(s=>'['+formatTime(s.t,'.').replace(/\.\d{3}$/,'')+'] '+s.text).join('\n')+'\n';
  const vtt=format==='vtt',escape=text=>String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return (vtt?'WEBVTT\n\n':'')+segments.map((s,i)=>(vtt?'':(i+1)+'\n')+formatTime(s.t,vtt?'.':',')+' --> '+formatTime(s.t+s.d,vtt?'.':',')+'\n'+escape(s.text)+'\n').join('\n');
}
const WEB_AUDIO_CAP=1.5*1024*1024*1024;
const WEB_AUDIO_MAX_AGE_MS=14*24*3600*1000;
const WEB_AUDIO_ORPHAN_GRACE_MS=3600*1000;
class TranscriptionService extends EventEmitter{
  constructor({root,toolsDir,resolveTarget,chunkSeconds,tools,cloud=engine.cloudAudio,translator=translateSegments,concurrency}){
    super();this.root=path.resolve(root);this.toolsDir=path.resolve(toolsDir);this.resolveTarget=resolveTarget||((p)=>p);this.tools=tools||engine.createTools(this.toolsDir);this.cloud=cloud;this.translator=translator;this.chunkSeconds=chunkSeconds;this.jobs=[];this.credentials=new Map();this.controllers=new Map();this.extraWrites=new Map();this.writes=Promise.resolve();this.web={};this.webDir=path.join(this.root,'web-audio');this.runs=new Map();this.thumbJobs=new Map();this.thumbActive=0;this.thumbWait=[];this.limits=concurrency?{offline:concurrency,ai:concurrency}:{...LIMITS};this.closed=false;this.ready=this.init();this.jobMachines=new Map();
  }
  async init(){
    await fsp.mkdir(this.root,{recursive:true});
    try{const data=JSON.parse(await fsp.readFile(path.join(this.root,'jobs.json'),'utf8'));if(Array.isArray(data.jobs))this.jobs=data.jobs.filter(j=>j&&/^[a-f0-9-]{16,70}$/.test(j.id)&&typeof j.file==='string');}catch(_){}
    try{const data=JSON.parse(await fsp.readFile(path.join(this.root,'web.json'),'utf8'));if(data&&data.web&&typeof data.web==='object')this.web=data.web;}catch(_){}
    for(const job of this.jobs)if(ACTIVE.has(job.state)){job.state='paused';job.phase='Interrupted — resume from the last completed section';job.interrupted=true;}
    await this.persist();
    await this.pruneWebAudio().catch(()=>{});
  }
  async pruneWebAudio({capBytes=WEB_AUDIO_CAP,maxAgeMs=WEB_AUDIO_MAX_AGE_MS,orphanGraceMs=WEB_AUDIO_ORPHAN_GRACE_MS,now=Date.now()}={}){
    if(this.webController)return {removed:0,bytesFreed:0};
    let names;try{names=await fsp.readdir(this.webDir);}catch(_){return {removed:0,bytesFreed:0};}
    const protectedFiles=new Set();
    const referencedFiles=new Set();
    for(const job of this.jobs){
      if(!job||typeof job.file!=='string')continue;
      const resolved=path.resolve(job.file);
      if(path.dirname(resolved)!==this.webDir)continue;
      const base=path.basename(resolved);
      referencedFiles.add(base);
      if(ACTIVE.has(job.state)||job.state==='paused'||job.state==='queued')protectedFiles.add(base);
    }
    const entries=[];
    for(const name of names){
      const full=path.join(this.webDir,name);
      try{
        const st=await fsp.stat(full);
        if(!st.isFile())continue;
        entries.push({name,full,size:st.size,mtimeMs:st.mtimeMs,protected:protectedFiles.has(name),orphan:!referencedFiles.has(name)});
      }catch(_){}
    }
    entries.sort((a,b)=>b.mtimeMs-a.mtimeMs);
    let total=0,removed=0,bytesFreed=0,webDirty=false;
    for(const e of entries){
      if(e.protected){total+=e.size;continue;}
      const age=now-e.mtimeMs;
      const expiredOrphan=e.orphan&&age>orphanGraceMs;
      const expiredDone=maxAgeMs>0&&age>maxAgeMs;
      const overCap=(total+e.size)>capBytes;
      if(expiredOrphan||expiredDone||overCap){
        try{await fsp.rm(e.full,{force:true});removed++;bytesFreed+=e.size;if(this.web[e.name]){delete this.web[e.name];webDirty=true;}}catch(_){}
      }else{
        total+=e.size;
      }
    }
    for(const name of Object.keys(this.web)){
      if(!names.includes(name)){delete this.web[name];webDirty=true;}
    }
    if(webDirty)await this.persistWeb().catch(()=>{});
    return {removed,bytesFreed};
  }
  persist(){const value={version:1,jobs:this.jobs.map(({controller,...job})=>job)};this.writes=this.writes.catch(()=>{}).then(()=>engine.atomic(path.join(this.root,'jobs.json'),value));return this.writes;}
  summary(job){if(!job)return null;const {fingerprint,...value}=job,web=this.webInfo(job.file);return web?{...value,sourceUrl:web.url,live:!!web.live,capturedAt:web.at}:{...value};}
  // The one authority for job.state. Persisted strings are unchanged, but an
  // illegal transition is refused instead of silently overwriting a terminal
  // or paused job. A failed transition returns false; callers abort their work.
  jobMachine(job){
    const key=String(job.id),existing=this.jobMachines.get(key);
    if(existing&&!existing.destroyed)return existing;
    const machine=stateMachine.create({...machineCatalog.machines.transcriptionJob,id:'transcription.job:'+key,state:machineCatalog.normalizeTranscriptionState(job.state),context:()=>({engine:job.engine||'',phase:job.phase||''})});
    this.jobMachines.set(key,machine);return machine;
  }
  transition(job,event,patch={}){
    const machine=this.jobMachine(job),result=machine.send(event,patch);
    if(!result.ok)return false;
    if(patch.phase!=null||job.engine)machine.setContext({...(patch.phase!=null?{phase:patch.phase}:{}),engine:job.engine||machine.context.engine});
    this.update(job,{...patch,state:machine.state});
    return true;
  }
  machines(){return [...this.jobMachines.values()].filter(machine=>!machine.destroyed).map(machine=>machine.snapshot());}
  // Web videos and streams are transcribed from audio fetched into webDir; the
  // index maps each fetched file back to its page URL and title.
  webInfo(file){try{return file&&path.dirname(path.resolve(file))===this.webDir?this.web[path.basename(file)]||null:null;}catch(_){return null;}}
  displayName(file){return this.webInfo(file)?.title||path.basename(file);}
  persistWeb(){return engine.atomic(path.join(this.root,'web.json'),{version:1,web:this.web});}
  webFind(url){const match=Object.entries(this.web).filter(([name,web])=>web.url===url&&!web.live&&fs.existsSync(path.join(this.webDir,name))).sort((a,b)=>(b[1].at||0)-(a[1].at||0))[0];return match?path.join(this.webDir,match[0]):null;}
  // cookieJar(url) -> Netscape cookie file of Deck's signed-in players (or null);
  // sites such as YouTube refuse anonymous yt-dlp requests from some networks.
  async fetchWeb({url,seconds,title,force=false},{status,cookieJar,runtimeArgs},progress){
    await this.ready;url=String(url||'');if(!/^https?:\/\//i.test(url)||url.length>4096)throw Error('Open a web video or stream in a slot first.');
    if(this.webController)throw Error('Another web audio download is running. Wait for it or stop it first.');
    const controller=this.webController=new AbortController(),signal=controller.signal;let jar=null,partialFile=null,downloadPrefix=null,complete=false;
    const task=(async()=>{
    try{
      if(!force){const cached=this.webFind(url);if(cached)return {file:cached,cached:true,live:false,title:this.web[path.basename(cached)].title};}
      const tool=await status();if(!tool?.installed||!tool.path){const e=Error('yt-dlp is needed to read audio from web videos. Install it, then try again.');e.missing=true;throw e;}
      progress({phase:'Checking the video',percent:0});
      await fsp.mkdir(this.webDir,{recursive:true});jar=cookieJar?await cookieJar(url,this.webDir).catch(()=>null):null;
      const runtime=runtimeArgs?await runtimeArgs(url):await videoRuntime.argsFor(url,this.toolsDir);
      signal.throwIfAborted();
      const common=['--ignore-config','--no-playlist','--no-warnings','--socket-timeout','20',...runtime,...(jar?['--cookies',jar]:[]),...(process.env.DECK_FFMPEG?['--ffmpeg-location',process.env.DECK_FFMPEG]:[])];
      const probe=async extra=>{
        const out=await engine.run(tool.path,['-J','--ignore-no-formats-error','-f','ba/b',...common,...(extra||[]),'--',url],{signal,timeout:90000});
        const j=JSON.parse(out.split(/\r?\n/).find(l=>l.startsWith('{'))||'null');const e=j?._type==='playlist'?(j.entries||[]).find(Boolean):j;
        if(!e)throw Error('No video was found on this page.');
        if(e.is_upcoming||e.live_status==='is_upcoming')throw Error('This stream has not started yet. Retry after it goes live.');
        const f=e.url?e:(e.requested_formats||[]).find(f=>f.acodec&&f.acodec!=='none')||(e.requested_formats||[])[0]||{};
        return {live:!!e.is_live,title:e.title||e.fulltitle,url:f.url||e.manifest_url,headers:f.http_headers||e.http_headers||{}};
      };
      let info;
      try{info=await probe();}
      catch(e){if(signal.aborted)throw e;const error=Error(videoRuntime.explain(e));error.repairable=videoRuntime.extractionIssue(e);throw error;}
      // Some YouTube videos expose only storyboards to the desktop clients;
      // the mobile web client still returns an audio format. Retry once.
      let extractorArgs=[];
      if(!info.url){
        let host='';try{host=new URL(url).hostname}catch(_){}
        if(/(^|\.)youtube\.com$|^youtu\.be$/i.test(host)&&!info.live){
          try{const alt=await probe(['--extractor-args','youtube:player_client=default,mweb']);if(alt.url){info=alt;extractorArgs=['--extractor-args','youtube:player_client=default,mweb'];}}catch(_){}
        }
      }
      if(!info.url)throw Object.assign(Error('This page did not expose a playable audio format. Open the video in a slot first (signed-in pages work best), update yt-dlp, or retry after it goes live.'),{repairable:true});
      const key=hash(url).slice(0,24)+'-'+crypto.randomBytes(6).toString('hex');let file;
      if(info.live){
        // Live: record the next N minutes of audio (Matroska survives an unclean end).
        const length=Math.max(30,Math.min(4*3600,Math.round(Number(seconds)||600))),minutes=Math.round(length/60);file=path.join(this.webDir,key+'-'+Date.now()+'.mka');partialFile=file;
        const headers=Object.entries(info.headers||{}).filter(([k])=>/^[A-Za-z0-9-]+$/.test(k)).map(([k,v])=>k+': '+String(v).replace(/[\r\n]/g,'')+'\r\n').join('');
        progress({phase:'Recording the live stream · 0:00 of '+minutes+' min',percent:0});
        await engine.run(process.env.DECK_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y',...(headers?['-headers',headers]:[]),'-i',info.url,'-t',String(length),'-vn','-c:a','aac','-b:a','96k','-progress','pipe:1',file],{signal,timeout:length*1000+120000,onOutput:text=>{const m=text.match(/out_time_us=(\d+)/g);if(!m)return;const done=Number(m[m.length-1].split('=')[1])/1e6;progress({phase:'Recording the live stream · '+Math.floor(done/60)+':'+String(Math.floor(done%60)).padStart(2,'0')+' of '+minutes+' min',percent:Math.min(100,done/length*100)});}});
      }else{
        downloadPrefix=key+'.';
        progress({phase:'Downloading audio',percent:0});
        await engine.run(tool.path,['-f','ba/b',...common,...extractorArgs,'--newline','--progress-template','download:deck-progress %(progress._percent_str)s','-o',path.join(this.webDir,key+'.%(ext)s'),'--',url],{signal,timeout:4*3600*1000,onOutput:text=>{const m=text.match(/deck-progress\s+([\d.]+)%/g);if(m)progress({phase:'Downloading audio',percent:Number(m[m.length-1].replace(/[^\d.]/g,''))||0});}});
        const name=(await fsp.readdir(this.webDir)).find(n=>n.startsWith(key+'.')&&!/\.(part|ytdl|temp)$/i.test(n)&&!/\.part-/i.test(n));
        if(!name)throw Error('yt-dlp finished without saving audio. Update yt-dlp and retry.');
        file=path.join(this.webDir,name);partialFile=file;if(!MEDIA.test(file)){await fsp.rm(file,{force:true}).catch(()=>{});throw Error('This site only offered a format that cannot be transcribed.');}
      }
      const entry={url,title:String(title||info.title||url).slice(0,300),live:!!info.live,at:Date.now()};
      this.web[path.basename(file)]=entry;await this.persistWeb();
      complete=true;return {file,cached:false,live:entry.live,title:entry.title};
    }catch(e){if(!complete&&partialFile){delete this.web[path.basename(partialFile)];await fsp.rm(partialFile,{force:true}).catch(()=>{});}if(!complete&&downloadPrefix)for(const name of await fsp.readdir(this.webDir).catch(()=>[]))if(name.startsWith(downloadPrefix))await fsp.rm(path.join(this.webDir,name),{force:true}).catch(()=>{});if(signal.aborted)throw signal.reason||Error('Stopped');if(videoRuntime.extractionIssue(e)&&!e.repairable)throw Object.assign(Error(videoRuntime.explain(e)),{repairable:true});throw e;}
    finally{if(this.webController===controller)this.webController=null;if(this.webTask===task)this.webTask=null;if(jar)await fsp.rm(jar,{force:true}).catch(()=>{});if(complete)this.pruneWebAudio().catch(()=>{});}
    })();
    this.webTask=task;
    return task;
  }
  list(){return this.jobs.map(j=>this.summary(j)).sort((a,b)=>b.createdAt-a.createdAt);}
  // True while any transcription work (including a web-audio download) can
  // still make progress. The main window uses this to stay alive in the tray
  // instead of quitting when the viewer closes it.
  busy(){return !this.closed&&(this.jobs.some(j=>ACTIVE.has(j.state))||!!this.webController||!!this.setupController);}
  update(job,patch){Object.assign(job,patch,{updatedAt:Date.now()});this.emit('change',{job:this.summary(job)});}
  folder(job){return path.join(this.root,job.id);}
  async localFile(target){const file=this.resolveTarget(target);if(!file||!path.isAbsolute(file)||!MEDIA.test(file))throw Error('Choose a local audio or video file. For browser-only files, reopen using Open file.');return await fsp.realpath(file);}
  async inspect(target){
    const file=await this.localFile(target);let raw;
    try{raw=await engine.run(process.env.DECK_FFPROBE||'ffprobe',['-v','error','-show_format','-show_streams','-of','json',file],{timeout:30000});}catch(e){throw Error('Could not inspect the audio. '+engine.safeError(e));}
    const data=JSON.parse(raw),audio=(data.streams||[]).filter(s=>s.codec_type==='audio').map(s=>({index:s.index,codec:s.codec_name,language:s.tags?.language||'',title:s.tags?.title||'',channels:s.channels}));
    if(!audio.length)throw Error('This file has no audio track to transcribe.');
    const duration=Number(data.format?.duration)||Math.max(...(data.streams||[]).map(s=>Number(s.duration)||0));if(!(duration>0&&Number.isFinite(duration)))throw Error('Could not determine the audio duration. Check that the file is complete.');
    return {file,name:this.displayName(file),duration,audio,...await identity(file)};
  }
  async lookup(target){await this.ready;const file=await this.localFile(target),id=await identity(file);const matches=this.jobs.filter(j=>j.sourceKey===id.key||(j.fingerprint===id.fingerprint&&j.size===id.size&&path.resolve(this.resolveTarget(j.file))===file)).sort((a,b)=>b.createdAt-a.createdAt),job=matches.find(j=>ACTIVE.has(j.state))||matches[0];if(job&&job.file!==file&&!ACTIVE.has(job.state)&&!fs.existsSync(this.resolveTarget(job.file))){job.file=file;job.name=this.displayName(file);await this.persist();}return this.summary(job);}
  async start(options,config){
    await this.ready;if(this.closed)throw Error('Deck is closing. Restart to resume transcription.');
    const source=await this.inspect(options.target),kind=['offline','hybrid'].includes(options.engine)?options.engine:'ai',language=safeLanguage(options.language),translate=kind==='hybrid'||options.translate!==false;
    const selected=Number.isInteger(options.audioTrackNumber)?source.audio[options.audioTrackNumber]:null;
    if(Number.isInteger(options.audioTrackNumber)&&!selected)throw Error(source.name+' has no audio track '+(options.audioTrackNumber+1)+'. Choose another track or exclude this file.');
    const track=selected?selected.index:Number.isInteger(options.track)?options.track:source.audio[0].index;
    if(!source.audio.some(t=>t.index===track))throw Error('That audio track is no longer available. Choose another track.');
    const from=Math.max(0,Number(options.from)||0),to=options.to==null?source.duration:Math.min(source.duration,Number(options.to));
    if(!Number.isFinite(to)||to<=from||from>=source.duration)throw Error('Choose a time range within the file.');
    const cfg=kind!=='offline'?engine.cleanConfig(config):null;
    if(kind==='ai'&&engine.speechModelIssue(cfg.model))throw Error(engine.speechModelIssue(cfg.model));
    const cacheKey=hash(JSON.stringify({source:source.key,kind,language,track,from,to,translate,model:cfg?.model||'whisper-base',base:cfg?.base||''})).slice(0,32);
    let job=options.force?null:this.jobs.filter(j=>j.cacheKey===cacheKey).sort((a,b)=>b.createdAt-a.createdAt)[0];
    if(job){if(options.priority!=null)await this.setPriority([job.id],options.priority);if(!ACTIVE.has(job.state)){job.file=source.file;job.name=source.name;await this.persist();if(job.state!=='complete')await this.resume(job.id,cfg);}else if(cfg)this.credentials.set(job.id,cfg);return {job:this.summary(job),cached:job.state==='complete'};}
    const id=options.force?cacheKey+'-'+crypto.randomBytes(4).toString('hex'):cacheKey;
    job={id,cacheKey,file:source.file,name:source.name,sourceKey:source.key,fingerprint:source.fingerprint,size:source.size,mtime:source.mtime,engine:kind,model:cfg?.model||'Whisper Base',provider:cfg?.provider||'offline',base:cfg?.base||'',chunkSeconds:this.chunkSeconds||(kind==='offline'?300:45),language,track,duration:source.duration,from,to,state:'queued',phase:'Waiting',priority:safePriority(options.priority),progress:0,completedChunks:0,segments:0,createdAt:Date.now(),updatedAt:Date.now()};
    if(cfg){job.format=cfg.format;job.reason=cfg.reason;}
    job.translate=translate;job.outputLanguage=translate?'en':language;
    this.jobs.push(job);if(cfg)this.credentials.set(job.id,cfg);await this.persist();this.emit('change',{job:this.summary(job)});this.pump();return {job:this.summary(job),cached:false};
  }
  async resume(id,config){await this.ready;const job=this.jobs.find(j=>j.id===id);if(!job)throw Error('Transcription not found.');if(ACTIVE.has(job.state)||job.state==='complete')return this.summary(job);if(job.engine==='ai'&&engine.speechModelIssue(job.model))throw Error(engine.speechModelIssue(job.model));await this.runs.get(id)?.catch(()=>{});if(job.engine!=='offline'){const cfg=engine.cleanConfig(config);if(cfg.base!==job.base||cfg.model!==job.model)throw Error('This job used '+job.model+'. Select that model or start a new transcription.');this.credentials.set(id,cfg);}if(!this.transition(job,'RESUME',{phase:'Waiting to resume',error:null,interrupted:false}))throw Error('This transcription is already '+job.state+'.');await this.persist();this.pump();return this.summary(job);}
  async stop(id,state='paused'){await this.ready;const job=this.jobs.find(j=>j.id===id);if(!job)return null;if(!ACTIVE.has(job.state))return this.summary(job);const canceled=state==='canceled';this.transition(job,canceled?'CANCEL':'PAUSE',{phase:canceled?'Canceled — completed sections are saved':'Paused — completed sections are saved'});this.controllers.get(id)?.abort(Error('Stopped'));await this.persist();return this.summary(job);}
  async read(id){await this.ready;const job=this.jobs.find(j=>j.id===id);if(!job)throw Error('Transcription not found.');try{return {job:this.summary(job),...JSON.parse(await fsp.readFile(path.join(this.folder(job),'result.json'),'utf8'))};}catch(e){if(e.code==='ENOENT')return {job:this.summary(job),segments:[],edits:{},notes:{}};throw e;}}
  saveExtra(id,extra){
    const pending=(this.extraWrites.get(id)||Promise.resolve()).catch(()=>{}).then(()=>this.saveExtraNow(id,extra));this.extraWrites.set(id,pending);
    return pending.finally(()=>{if(this.extraWrites.get(id)===pending)this.extraWrites.delete(id);});
  }
  async saveExtraNow(id,extra){
    const result=await this.read(id),job=this.jobs.find(j=>j.id===id);
    if(job.state!=='complete')throw Error('Finish transcription before saving AI edits or notes.');
    if(extra.kind==='notes'){const name=String(extra.name||'Notes').slice(0,100),text=String(extra.text||'');if(text.length>2000000)throw Error('AI notes are too large to save.');result.notes={...result.notes,[name]:{text,title:String(extra.title||name).slice(0,200),at:Date.now()}};}
    else if(extra.kind==='edit'){
      const name=String(extra.name||'Edited').slice(0,80);if(!Array.isArray(extra.texts)||extra.texts.length!==result.segments.length)throw Error('The edited transcript must retain every original timestamp.');
      result.edits={...result.edits,[name]:result.segments.map((s,i)=>{const text=String(extra.texts[i]||s.text).slice(0,10000),cue={...s,text};if(text!==s.text){delete cue.words;delete cue.wordTiming;}return cue;})};
    }else if(extra.kind==='words'){
      const index=Number(extra.index),cue=result.segments[index];if(!Number.isInteger(index)||!cue||!Array.isArray(extra.words)||extra.words.length>10000)throw Error('Choose a valid transcript segment.');let previous=cue.t;const words=extra.words.map(w=>{const t=Number(w.t),d=Number(w.d),text=String(w.text||'').trim();if(!text||text.length>200||!Number.isFinite(t)||!Number.isFinite(d)||d<=0||t<previous-.001||t<cue.t||t+d>cue.t+cue.d+.01)throw Error('Word times must be ordered and stay inside their subtitle segment.');previous=t+d;return {t,d,text};});if(!words.length)throw Error('Keep at least one word.');result.segments[index]={...cue,words,wordTiming:'user-edited',text:words.map(w=>w.text).join(' ')};
    }else throw Error('Unknown transcript update.');
    delete result.job;await engine.atomic(path.join(this.folder(job),'result.json'),result);this.emit('change',{job:this.summary(job),resultChanged:true});return true;
  }
  async remove(id){await this.ready;await this.extraWrites.get(id)?.catch(()=>{});const job=this.jobs.find(j=>j.id===id);if(!job)return false;if(ACTIVE.has(job.state)||this.controllers.has(id))throw Error('Pause the transcription before removing its saved result.');const folder=this.folder(job);if(path.dirname(folder)!==this.root)throw Error('Invalid transcript location');this.jobs=this.jobs.filter(j=>j.id!==id);this.jobMachines.get(String(id))?.destroy();this.jobMachines.delete(String(id));await this.persist();await fsp.rm(folder,{recursive:true,force:true});this.credentials.delete(id);
    if(this.webInfo(job.file)&&!this.jobs.some(j=>j.file===job.file)){delete this.web[path.basename(job.file)];await this.persistWeb();await fsp.rm(job.file,{force:true}).catch(()=>{});}this.emit('change',{removed:id});return true;}
  async setPriority(ids,priority){await this.ready;const value=safePriority(priority),changed=[];for(const job of this.jobs)if(ids.includes(job.id)&&(job.priority||0)!==value){this.update(job,{priority:value});changed.push(job.id);}if(changed.length)await this.persist();return changed.length;}
  // Stops a running or waiting job first, so one action clears any job.
  async discard(id){await this.ready;const job=this.jobs.find(j=>j.id===id);if(!job)return false;if(ACTIVE.has(job.state))await this.stop(id,'canceled');await this.runs.get(id)?.catch(()=>{});const removed=await this.remove(id);
    if(removed&&!this.jobs.some(j=>j.sourceKey===job.sourceKey))await fsp.rm(path.join(this.root,'thumbs',hash(job.sourceKey).slice(0,24)),{recursive:true,force:true}).catch(()=>{});return removed;}
  // Bulk operations report per-job failures instead of stopping at the first.
  async bulk(op,ids,config,configs){
    await this.ready;ids=[...new Set((Array.isArray(ids)?ids:[]).map(String))].filter(id=>this.jobs.some(j=>j.id===id));const failed=[];
    if(op==='priority-high'||op==='priority-normal'||op==='priority-low')return {done:await this.setPriority(ids,op==='priority-high'?1:op==='priority-low'?-1:0),failed};
    let done=0;this.bulkDepth=(this.bulkDepth||0)+1;try{for(const id of ids){try{
      if(op==='pause'||op==='cancel')await this.stop(id,op==='cancel'?'canceled':'paused');
      else if(op==='resume')await this.resume(id,configs?.[id]||config);
      else if(op==='remove')await this.discard(id);
      else throw Error('Unknown bulk action');done++;
    }catch(e){failed.push({id,name:this.jobs.find(j=>j.id===id)?.name||id,error:engine.safeError(e)});}}}finally{this.bulkDepth--;this.pump();}
    return {done,failed};
  }
  // Writes every finished transcript into one folder, skipping unfinished ones.
  async exportMany(ids,format,folder){
    await this.ready;format=['txt','srt','vtt'].includes(format)?format:'txt';const written=[],skipped=[],failed=[];
    for(const job of this.jobs.filter(j=>ids.includes(j.id))){
      try{
      const result=await this.read(job.id),segments=result.segments||[];if(job.state!=='complete'||!segments.length){skipped.push(job.name);continue;}
      const base=safeName(job.name?path.basename(job.name,path.extname(job.name)):path.basename(job.file,path.extname(job.file)))||'transcript';let name=base+'.transcript.'+format,n=2;
      for(;;){try{await fsp.writeFile(path.join(folder,name),exportText(segments,format),{encoding:'utf8',flag:'wx'});break;}catch(e){if(e.code!=='EEXIST')throw e;name=base+' ('+(n++)+').transcript.'+format;}}
      written.push(name);
      }catch(e){failed.push({id:job.id,name:job.name,error:engine.safeError(e)});}
    }
    return {written,skipped,failed};
  }
  // Frames from the video as JPEG data URLs, cached per recording. Audio-only
  // files return none (or their cover art when ffmpeg finds one).
  async thumbs(target,count){
    await this.ready;const file=await this.localFile(target),id=await identity(file),dir=path.join(this.root,'thumbs',hash(id.key).slice(0,24)),n=Math.max(1,Math.min(6,Number(count)||1));
    const key=dir+'|'+n;if(this.thumbJobs.has(key))return this.thumbJobs.get(key);
    const task=(async()=>{
      if(this.closed)return [];this.thumbController||=new AbortController();const signal=this.thumbController.signal;await fsp.mkdir(dir,{recursive:true});let duration=0;try{const data=JSON.parse(await engine.run(process.env.DECK_FFPROBE||'ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',file],{timeout:20000,signal}));if(!data.streams?.some(s=>s.codec_type==='video'))return [];duration=Number(data.format?.duration)||0;}catch(_){return [];}
      const out=[];for(let i=0;i<n;i++){
        if(this.closed)break;
        const at=duration>0?duration*(n===1?0.1:0.08+0.84*i/Math.max(1,n-1)):0,shot=path.join(dir,'frame-'+(n===1?'cover':i+'of'+n)+'.jpg');
        if(!fs.existsSync(shot)){await this.thumbSlot();try{await engine.run(process.env.DECK_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-ss',String(at),'-i',file,'-map','0:v:0','-frames:v','1','-vf','scale=480:-2','-q:v','5',shot],{timeout:30000,signal});}catch(_){}finally{this.thumbDone();}}
        try{out.push({t:at,src:'data:image/jpeg;base64,'+(await fsp.readFile(shot)).toString('base64')});}catch(_){if(i===0)break;}
      }
      return out;
    })().finally(()=>this.thumbJobs.delete(key));
    this.thumbJobs.set(key,task);return task;
  }
  // At most two frame grabs at once, so a long job list does not start dozens of ffmpeg processes.
  thumbSlot(){if(this.thumbActive<2){this.thumbActive++;return Promise.resolve();}return new Promise(r=>this.thumbWait.push(r));}
  thumbDone(){const next=this.thumbWait.shift();if(next)next();else this.thumbActive--;}
  // Starts queued jobs by priority, then age, while each engine has a free slot.
  pump(){
    if(this.closed||this.bulkDepth)return;const was=this.runs.size;
    for(const job of this.jobs.filter(j=>j.state==='queued').sort(queueOrder)){
      if(this.runs.has(job.id))continue;
      const kind=job.engine==='ai'?'ai':'offline';if([...this.runs.values()].filter(r=>r.kind===kind).length>=this.limits[kind])continue;
      const promise=this.work(job).catch(e=>{this.transition(job,'FAIL',{phase:'Could not save transcription',error:engine.safeError(e)});}).finally(()=>{this.runs.delete(job.id);if(!this.closed)this.pump();if(!this.runs.size)this.emit('working',false);});
      promise.kind=kind;this.runs.set(job.id,promise);
    }
    if(!was&&this.runs.size)this.emit('working',true);
  }
  idle(){return Promise.allSettled([...this.runs.values()]);}
  // Splits the cores between the offline jobs running right now.
  threads(){const n=[...this.runs.values()].filter(r=>r.kind==='offline').length||1;return String(Math.max(2,Math.min(8,Math.floor(CORES/n))));}
  async work(job){
    const controller=new AbortController(),signal=controller.signal;this.controllers.set(job.id,controller);
    const folder=this.folder(job),wav=path.join(folder,'working.wav'),prefix=path.join(folder,'working');
    try{
      if(!this.transition(job,'BEGIN',{phase:'Preparing audio',error:null})){controller.abort(Error('Stopped'));return;}
      await this.persist();await fsp.mkdir(folder,{recursive:true});
      const source=await this.inspect(job.file);if(source.key!==job.sourceKey){if(source.fingerprint!==job.fingerprint||source.size!==job.size)throw Error('The source file changed. Start a new transcription to use the updated file.');job.sourceKey=source.key;job.mtime=source.mtime;}
      const cfg=this.credentials.get(job.id);if(job.engine!=='offline'&&!cfg)throw Error('Resume with the AI model configured in Settings.');
      const local=job.engine!=='ai'?await this.tools.ensure(status=>this.update(job,{phase:status.phase,setupProgress:status.percent}),signal):null;
      signal.throwIfAborted();
      const seconds=job.chunkSeconds||(job.engine==='offline'?300:45),total=Math.ceil((job.to-job.from)/seconds);let segments=[];
      for(let index=0;index<total;index++){
        signal.throwIfAborted();
        const checkpoint=path.join(folder,'chunk-'+index+'.json');
        if(index<job.completedChunks&&fs.existsSync(checkpoint)){const saved=JSON.parse(await fsp.readFile(checkpoint,'utf8'));segments=mergeSegments(segments,saved.segments,job.from+index*seconds);continue;}
        const stat=await fsp.stat(job.file);if(stat.size!==job.size||Math.round(stat.mtimeMs)!==job.mtime)throw Error('The source file changed during transcription. Start again with the updated file.');
        const nominal=job.from+index*seconds,start=index?Math.max(job.from,nominal-1.5):nominal,end=Math.min(job.to,nominal+seconds),duration=end-start;
        this.transition(job,'PREPARE',{phase:'Reading audio · section '+(index+1)+' of '+total,progress:index/total*100});signal.throwIfAborted();
        await engine.run(process.env.DECK_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-ss',String(start),'-i',job.file,'-t',String(duration),'-map','0:'+job.track,'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',wav],{signal,timeout:Math.max(60000,duration*1500)});
        let cues=[],language=job.sourceLanguage||job.language;
        if(!wavSilent(await fsp.readFile(wav))){
          this.transition(job,'TRANSCRIBE',{phase:'Transcribing · section '+(index+1)+' of '+total});signal.throwIfAborted();
          if(local){
            const speechFile=path.join(folder,'speech-'+index+'.json');let speech;
            if(job.engine==='hybrid')try{speech=JSON.parse(await fsp.readFile(speechFile,'utf8'));}catch(_){}
            if(!speech){
              await engine.run(local.cli,['-m',local.model,'-f',wav,'-ojf','-of',prefix,'-l',job.language==='auto'?'auto':job.language.split('-')[0],...(job.engine==='offline'&&job.translate?['-tr']:[]),'-t',this.threads(),'-bs','1','-bo','1','-ng','-pp','-ml','84','-sow'],{signal,onOutput:text=>{const match=text.match(/progress\s*=\s*(\d+)%/);if(match)this.update(job,{progress:(index+Number(match[1])/100)/total*100});}});
              const data=JSON.parse(await fsp.readFile(prefix+'.json','utf8'));cues=engine.parseSegments(data,duration,start);language=data.result?.language||language;
              if(job.engine==='hybrid'){speech={segments:cues,language};await engine.atomic(speechFile,speech);}
            }else{cues=speech.segments;language=speech.language;}
            if(job.engine==='hybrid'){
              this.update(job,{phase:'Translating to English - section '+(index+1)+' of '+total});
              cues=await this.translator(cues,cfg,signal);
            }
          }else{
            const data=await this.cloud(wav,cfg,duration,job.language,signal,{start,translate:!!job.translate});cues=data.segments.map(s=>({...s,t:s.t+start,...(s.words?{words:s.words.map(w=>({...w,t:w.t+start}))}:{})}));language=data.language;
          }
        }
        signal.throwIfAborted();await engine.atomic(checkpoint,{segments:cues});segments=mergeSegments(segments,cues,nominal);
        const previous=await this.read(job.id);await engine.atomic(path.join(folder,'result.json'),{segments,language:job.translate?'en':language,sourceLanguage:language,edits:previous.edits||{},notes:previous.notes||{}});
        this.update(job,{completedChunks:index+1,segments:segments.length,detectedLanguage:job.translate?'en':language,sourceLanguage:language,progress:(index+1)/total*100,setupProgress:null});await this.persist();
        await fsp.unlink(wav).catch(()=>{});await fsp.unlink(prefix+'.json').catch(()=>{});
      }
      signal.throwIfAborted();this.transition(job,'COMPLETE',{phase:segments.length?'Transcript ready':'No speech detected',progress:100,error:null});await this.persist();
      this.pruneWebAudio().catch(()=>{});
    }catch(e){if(!signal.aborted)this.transition(job,'FAIL',{phase:'Needs attention — completed sections are saved',error:engine.safeError(e)});await this.persist();}
    finally{this.controllers.delete(job.id);this.credentials.delete(job.id);await fsp.unlink(wav).catch(()=>{});await fsp.unlink(prefix+'.json').catch(()=>{});}
  }
  async recoverLocal(){await this.ready;for(const job of this.jobs)if(job.engine==='offline'&&job.interrupted){this.transition(job,'RECOVER',{interrupted:false});}await this.persist();this.pump();}
  close(){
    if(this.closePromise)return this.closePromise;
    this.closed=true;this.thumbController?.abort(Error('Deck closed'));this.webController?.abort(Error('Deck closed'));
    this.closePromise=(async()=>{await this.ready;for(const job of this.jobs)if(ACTIVE.has(job.state)){this.transition(job,'INTERRUPT',{interrupted:true,phase:'Interrupted — resume from the last completed section'});this.controllers.get(job.id)?.abort(Error('Deck closed'));}this.credentials.clear();await this.idle();await Promise.allSettled([...this.extraWrites.values(),...this.thumbJobs.values(),...(this.webTask?[this.webTask]:[])]);try{for(const name of await fsp.readdir(this.webDir).catch(()=>[]))if(/^\.cookies-[a-f0-9]+\.txt$/i.test(name))await fsp.rm(path.join(this.webDir,name),{force:true}).catch(()=>{});}catch(_){}await this.persist();await this.writes;})();
    return this.closePromise;
  }
}
function register(ipcMain,electron,options){
  const {app,dialog,BrowserWindow,powerSaveBlocker}=electron;
  const root=path.join(app.getPath('userData'),'transcripts'),toolsDir=process.env.DECK_TRANSCRIPTION_TOOLS||path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'Deck','speech-tools');
  const service=new TranscriptionService({root,toolsDir,resolveTarget:options.resolve});
  let awake=null;
  service.on('working',active=>{try{if(active&&awake==null&&app.isReady())awake=powerSaveBlocker.start('prevent-app-suspension');if(!active&&awake!=null){powerSaveBlocker.stop(awake);awake=null;}}catch(_){} });
  // The players' signed-in session (main session) as a Netscape cookie file for yt-dlp.
  async function webCookieJar(url,dir){
    const host=new URL(url).hostname.toLowerCase(),parts=host.split('.'),multi=/\.(?:co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(host);
    const base=parts.length>(multi?3:2)?parts.slice(multi?-3:-2).join('.'):host,domains=new Set([base]);if(/(^|\.)(youtube\.com|youtu\.be)$/.test(host))['youtube.com','google.com'].forEach(d=>domains.add(d));
    const rows=[];for(const c of await electron.session.defaultSession.cookies.get({})){const d=String(c.domain||'').toLowerCase().replace(/^\./,'');if(![...domains].some(x=>d===x||d.endsWith('.'+x)))continue;if(/[\t\r\n]/.test(c.name+c.value))continue;rows.push([c.domain.startsWith('.')?c.domain:(c.hostOnly?c.domain:'.'+c.domain),c.domain.startsWith('.')||!c.hostOnly?'TRUE':'FALSE',c.path||'/',c.secure?'TRUE':'FALSE',String(Math.floor(c.expirationDate||0)),c.name,c.value].join('\t'));}
    if(!rows.length)return null;const file=path.join(dir,'.cookies-'+crypto.randomBytes(6).toString('hex')+'.txt');await fsp.writeFile(file,'# Netscape HTTP Cookie File\n'+rows.join('\n')+'\n',{encoding:'utf8',mode:0o600});return file;
  }
  const trusted=event=>event.senderFrame===event.sender.mainFrame&&options.isUIURL(event.senderFrame.url);
  const lastStates=new Map();
  service.on('change',event=>{
    for(const win of BrowserWindow.getAllWindows())if(!win.isDestroyed()&&options.isUIURL(win.webContents.getURL()))win.webContents.send('transcription-update',event);
    // Finished/failed jobs get an OS/Deck notification when the viewer is not
    // looking at Deck (window hidden, minimized or another app focused).
    const job=event.job;
    if(job&&!event.resultChanged){
      const previous=lastStates.get(job.id);
      lastStates.set(job.id,job.state);
      if(previous&&previous!==job.state&&(job.state==='complete'||job.state==='failed')){
        try{ if(options.isBackground?.())options.notify?.(job); }catch(_){}
      }
    }
  });
  ipcMain.handle('transcription',async(event,p)=>{
    try{
      if(!trusted(event))throw Error('Transcription is only available from Deck.');await service.ready;p=p||{};
      if(p.action==='info')return {ok:true,info:await service.inspect(p.target),tools:await service.tools.info()};
      if(p.action==='list')return {ok:true,jobs:service.list()};
      if(p.action==='machines')return {ok:true,machines:service.machines(),inventory:machineCatalog.inventory};
      if(p.action==='lookup')return {ok:true,job:await service.lookup(p.target)};
      if(p.action==='web-find')return {ok:true,file:service.webFind(String(p.url||''))};
      if(p.action==='web-cancel'){service.webController?.abort(Error('Stopped'));return {ok:true};}
      if(p.action==='web-fetch'){
        const before=service.webController,resolver={status:()=>require('./web-resolve').status(),runtimeArgs:url=>require('./web-resolve').runtimeArgs(url),cookieJar:webCookieJar};
        try{return {ok:true,...await service.fetchWeb({url:p.url,seconds:p.seconds,title:p.title,force:p.force===true},resolver,status=>service.emit('change',{web:{url:String(p.url||''),...status}}))};}
        catch(e){if(e?.missing||e?.repairable)return {ok:false,missing:!!e.missing,repairable:!!e.repairable,error:engine.safeError(e)};if(!before&&/^(Stopped|Canceled)$/.test(String(e?.message||'')))return {ok:false,canceled:true};throw e;}
      }
      if(p.action==='start')return {ok:true,...await service.start(p,p.config)};
      if(p.action==='read')return {ok:true,...await service.read(p.id)};
      if(p.action==='phrase-clip'){
        const result=await service.read(p.id),from=Number(p.from),to=Number(p.to),job=result.job;if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<=from||to-from>1200||to>job.duration+.1)throw Error('Choose a phrase within the recording, up to 20 minutes.');
        const save=await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender),{title:'Export selected phrase',defaultPath:path.join(app.getPath('videos'),path.basename(job.file,path.extname(job.file))+'-phrase.mkv'),filters:[{name:'Matroska video or audio',extensions:['mkv']}]});if(save.canceled||!save.filePath)return {ok:false,canceled:true};
        await engine.run(process.env.DECK_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-nostdin','-y','-i',job.file,'-ss',String(from),'-t',String(to-from),'-map','0:v:0?','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-c:a','aac',save.filePath],{timeout:Math.max(120000,(to-from)*5000)});return {ok:true,path:save.filePath};
      }
      if(p.action==='resume')return {ok:true,job:await service.resume(p.id,p.config)};
      if(p.action==='pause'||p.action==='cancel')return {ok:true,job:await service.stop(p.id,p.action==='cancel'?'canceled':'paused')};
      if(p.action==='remove')return {ok:await service.discard(p.id)};
      if(p.action==='priority')return {ok:true,changed:await service.setPriority([].concat(p.ids||p.id||[]).map(String),p.priority)};
      if(p.action==='bulk')return {ok:true,...await service.bulk(String(p.op||''),p.ids,p.config,p.configs)};
      if(p.action==='thumbs')return {ok:true,frames:await service.thumbs(p.target,p.count)};
      if(p.action==='export-many'){
        const ids=[].concat(p.ids||[]).map(String),picked=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'Export transcripts to a folder',defaultPath:app.getPath('documents'),properties:['openDirectory','createDirectory']});
        if(picked.canceled||!picked.filePaths.length)return {ok:false,canceled:true};return {ok:true,folder:picked.filePaths[0],...await service.exportMany(ids,p.format,picked.filePaths[0])};
      }
      if(p.action==='save-extra')return {ok:await service.saveExtra(p.id,p.extra)};
      if(p.action==='audio-models')return {ok:true,models:await engine.audioModels(p.provider,p.models)};
      if(p.action==='capability'){
        const report=await engine.capability(p.config,{probe:!!p.probe,toolsDir});await engine.atomic(path.join(root,'audio-capability.json'),report);return {ok:true,report};
      }
      if(p.action==='tools'){return {ok:true,tools:await service.tools.info()};}
      if(p.action==='choose-ffmpeg'){
        const picked=await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender),{title:'Locate ffmpeg',properties:['openFile'],filters:process.platform==='win32'?[{name:'FFmpeg executable',extensions:['exe']}]:[]});
        if(picked.canceled||!picked.filePaths.length)return {ok:false,canceled:true};const executable=picked.filePaths[0],probe=path.join(path.dirname(executable),process.platform==='win32'?'ffprobe.exe':'ffprobe');
        if(!/^ffmpeg(?:\.exe)?$/i.test(path.basename(executable))||!fs.existsSync(probe))throw Error('Choose ffmpeg from a folder that also contains ffprobe.');
        await engine.run(executable,['-version'],{timeout:5000});process.env.DECK_FFMPEG=executable;process.env.DECK_FFPROBE=probe;await engine.atomic(path.join(toolsDir,'tools.json'),{ffmpeg:executable});return {ok:true,tools:await service.tools.info()};
      }
      if(p.action==='setup-cancel'){service.setupController?.abort(Error('Setup canceled'));return {ok:true};}
      if(p.action==='setup'){if(service.setupController)throw Error('Offline setup is already running.');service.setupController=new AbortController();try{return {ok:true,tools:await service.tools.ensure(status=>service.emit('change',{setup:status}),service.setupController.signal)};}finally{service.setupController=null;}}
      if(p.action==='export'){
        const result=await service.read(p.id),format=['txt','srt','vtt'].includes(p.format)?p.format:'txt',segments=result.edits?.[p.variant]||result.segments;
        if(!segments.length)throw Error('No transcript lines are ready to export.');
        const parent=BrowserWindow.fromWebContents(event.sender),web=service.webInfo(result.job.file),name=(web?String(web.title).replace(/[\\/:*?"<>|\x00-\x1f]+/g,' ').trim().slice(0,120)||'web-video':path.basename(result.job.file,path.extname(result.job.file)))+'.transcript.'+format;
        const saved=await dialog.showSaveDialog(parent,{title:'Export transcript',defaultPath:path.join(web?app.getPath('downloads'):path.dirname(result.job.file),name),filters:[{name:format.toUpperCase(),extensions:[format]}]});
        if(saved.canceled||!saved.filePath)return {ok:false,canceled:true};await fsp.writeFile(saved.filePath,exportText(segments,format),'utf8');return {ok:true,path:saved.filePath};
      }
      throw Error('Unknown transcription action');
    }catch(e){return {ok:false,error:engine.safeError(e)};}
  });
  app.whenReady().then(()=>service.recoverLocal()).catch(()=>{});
  let closing=false,closed=false;
  app.on('before-quit',event=>{if(closed)return;event.preventDefault();if(closing)return;closing=true;service.setupController?.abort(Error('Deck closed'));Promise.race([service.close(),new Promise(r=>setTimeout(r,8000))]).catch(()=>{}).finally(()=>{closed=true;app.quit();});});
  return service;
}
module.exports={register,TranscriptionService,identity,wavSilent,mergeSegments,exportText,safeLanguage,queueOrder};
