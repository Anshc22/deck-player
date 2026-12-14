'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {pipeline}=require('node:stream/promises');
const {Readable,Transform}=require('node:stream');
const exec=promisify(execFile);
const RELEASE='b5454';
const BINARIES={
  arm64:{name:'whisper-bin-win-cpu-arm64.zip',sha:'28c37e7b598c3d9bbfef94f3bd67f2ee6f12b7c86f3da5edcf5e4308d615ff6d'},
  x64:{name:'whisper-bin-x64.zip',sha:'6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb'}
};
const MODEL={name:'ggml-base.bin',bytes:147951465,sha:'60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe',url:'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin'};
function stopped(signal){signal?.throwIfAborted();}
function speechModelIssue(model){return /(?:^|\/)muse-spark-1\.3(?:[.-]|$)/i.test(String(model||''))?'Muse Spark 1.3 can miss speech or invent subtitle text. Use Offline to transcribe audio; this model remains available for summaries, translation and other text tools.':'';}
function safeError(e){return String(e?.message||e).replace(/Bearer\s+\S+/gi,'Bearer <redacted>').slice(0,400);}
async function atomic(file,value){await fsp.mkdir(path.dirname(file),{recursive:true});const tmp=file+'.'+crypto.randomUUID()+'.tmp';try{await fsp.writeFile(tmp,JSON.stringify(value),{encoding:'utf8',flush:true});await fsp.rename(tmp,file);}finally{await fsp.unlink(tmp).catch(()=>{});}}
async function download(url,file,sha,progress,signal){
  await fsp.mkdir(path.dirname(file),{recursive:true});const temp=file+'.part';
  try{
    const response=await fetch(url,{signal,headers:{'User-Agent':'Deck-transcription'}});
    if(!response.ok||!response.body)throw Error('Download failed (HTTP '+response.status+'). Retry when connected.');
    const hash=crypto.createHash('sha256');let size=0,last=0;const total=Number(response.headers.get('content-length'))||0;
    const meter=new Transform({transform(chunk,_,done){size+=chunk.length;hash.update(chunk);if(Date.now()-last>400){last=Date.now();progress?.(size,total);}done(null,chunk);}});
    await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(temp),{signal});
    if(sha&&hash.digest('hex')!==sha)throw Error('Downloaded file failed its integrity check. Retry setup.');
    await fsp.rename(temp,file);progress?.(size,total||size);
  }catch(e){await fsp.unlink(temp).catch(()=>{});throw e;}
}
function run(command,args,{signal,onOutput,timeout=0,maxBuffer=32*1024*1024}={}){
  return new Promise((resolve,reject)=>{
    stopped(signal);const child=spawn(command,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});let output='',timer,aborted=false;
    try{os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch(_){}
    const cancel=()=>{aborted=true;child.kill();};signal?.addEventListener('abort',cancel,{once:true});
    if(timeout)timer=setTimeout(()=>{aborted=true;child.kill();},timeout);
    const read=data=>{output=(output+data.toString()).slice(-maxBuffer);onOutput?.(data.toString());};child.stdout.on('data',read);child.stderr.on('data',read);
    child.on('error',e=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(e.code==='ENOENT'?Error(path.basename(command)+' was not found. Install it or choose its location.'):e);});
    child.on('close',code=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(signal?.aborted)return reject(signal.reason||Error('Canceled'));if(aborted)return reject(Error('Processing timed out. Retry this section.'));if(code!==0)return reject(Error(path.basename(command)+' failed: '+output.slice(-1200)));resolve(output);});
  });
}
async function findCli(dir){
  if(!fs.existsSync(dir))return null;
  for(const item of await fsp.readdir(dir,{withFileTypes:true})){const file=path.join(dir,item.name);if(item.isFile()&&/^whisper-cli(?:\.exe)?$/i.test(item.name))return file;}
  for(const item of await fsp.readdir(dir,{withFileTypes:true})){if(item.isDirectory()){const found=await findCli(path.join(dir,item.name));if(found)return found;}}
  return null;
}
// Standard and Torrents share the tools cache. Hold the lock across downloads
// and extraction, and recover it if an edition was closed during setup.
async function setupLock(dir,progress,signal){
  await fsp.mkdir(dir,{recursive:true});const file=path.join(dir,'.install.lock'),token=crypto.randomUUID();
  for(;;){
    stopped(signal);
    try{
      const handle=await fsp.open(file,'wx');
      try{await handle.writeFile(JSON.stringify({pid:process.pid,token}));}finally{await handle.close();}
      return async()=>{try{const owner=JSON.parse(await fsp.readFile(file,'utf8'));if(owner.token===token)await fsp.unlink(file);}catch(_){};};
    }catch(e){if(e.code!=='EEXIST')throw e;}
    try{
      const owner=JSON.parse(await fsp.readFile(file,'utf8'));if(!Number.isInteger(owner.pid)||owner.pid<=0)throw Error('Incomplete setup lock');let alive=true;
      try{process.kill(owner.pid,0);}catch(e){if(e.code==='ESRCH')alive=false;}
      if(!alive){await fsp.unlink(file).catch(()=>{});continue;}
    }catch(_){try{if(Date.now()-(await fsp.stat(file)).mtimeMs>5000){await fsp.unlink(file).catch(()=>{});continue;}}catch(_){};}
    progress?.({phase:'Waiting for offline setup in another Deck window',percent:0});
    await require('node:timers/promises').setTimeout(400,null,{signal});
  }
}
function createTools(dir){
  try{const saved=JSON.parse(fs.readFileSync(path.join(dir,'tools.json'),'utf8'));if(saved.ffmpeg&&fs.existsSync(saved.ffmpeg)){process.env.DECK_FFMPEG=saved.ffmpeg;const probe=path.join(path.dirname(saved.ffmpeg),process.platform==='win32'?'ffprobe.exe':'ffprobe');if(fs.existsSync(probe))process.env.DECK_FFPROBE=probe;}}catch(_){}
  const arch=/arm/i.test(os.machine())?'arm64':process.arch,bin=path.join(dir,RELEASE,arch),model=path.join(dir,MODEL.name);let installing=null;
  async function info(){
    const cli=process.env.DECK_WHISPER_CLI||await findCli(bin),modelFile=process.env.DECK_WHISPER_MODEL||model;
    let ffmpeg=false,ffprobe=false;try{await exec(process.env.DECK_FFMPEG||'ffmpeg',['-version'],{windowsHide:true,timeout:5000,maxBuffer:65536});ffmpeg=true;}catch(_){}
    try{await exec(process.env.DECK_FFPROBE||'ffprobe',['-version'],{windowsHide:true,timeout:5000,maxBuffer:65536});ffprobe=true;}catch(_){}
    return {ready:!!cli&&fs.existsSync(modelFile),ffmpeg,ffprobe,cli:cli||null,model:modelFile,modelName:'Whisper Base (multilingual)',downloadBytes:MODEL.bytes,arch};
  }
  async function ensure(progress,signal){
    const current=await info();if(current.ready)return current;
    if(installing)return installing;
    installing=(async()=>{
      const unlock=await setupLock(dir,progress,signal);
      try{
      const current=await info();if(current.ready)return current;
      if(process.platform!=='win32'||!BINARIES[arch])throw Error('Choose an installed whisper-cli and speech model on this platform.');
      const spec=BINARIES[arch];
      if(!current.cli){
        const archive=path.join(dir,spec.name);progress?.({phase:'Downloading offline engine',percent:0});
        await download('https://github.com/ggml-org/whisper.cpp/releases/download/'+RELEASE+'/'+spec.name,archive,spec.sha,(n,total)=>progress?.({phase:'Downloading offline engine',percent:total?n/total*100:0}),signal);
        const Zip=require('adm-zip');await fsp.mkdir(bin,{recursive:true});
        for(const entry of new Zip(archive).getEntries()){
          stopped(signal);if(entry.isDirectory)continue;
          const destination=path.resolve(bin,entry.entryName.replace(/\\/g,'/'));
          if(!destination.startsWith(bin+path.sep))throw Error('Unsafe engine archive entry');
          await fsp.mkdir(path.dirname(destination),{recursive:true});await fsp.writeFile(destination,entry.getData());
        }
        await fsp.unlink(archive).catch(()=>{});
      }
      if(!fs.existsSync(current.model)){
        progress?.({phase:'Downloading speech model',percent:0});
        await download(MODEL.url,model,MODEL.sha,(n,total)=>progress?.({phase:'Downloading speech model',percent:total?n/total*100:0}),signal);
      }
      const ready=await info();if(!ready.ready)throw Error('Offline setup did not produce a usable engine. Retry setup.');return ready;
      }finally{await unlock();}
    })().finally(()=>{installing=null;});return installing;
  }
  return {info,ensure};
}
function plainResponse(json){return json?.output_text||(json?.output||[]).filter(o=>o.type==='message').flatMap(o=>o.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n')||json?.choices?.[0]?.message?.content||(json?.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n')||'';}
function parseWords(segment, start, end, offset=0) {
  const tokens=!Array.isArray(segment.words),raw=tokens?segment.tokens:segment.words,out=[];
  if(!Array.isArray(raw))return out;
  for(const w of raw){const text=String(w.word??w.text??'');if(!text.trim()||/^\s*\[.*\]\s*$/.test(text))continue;const t=Number(w.start??w.t??(w.offsets?.from/1000)),stop=Number(w.end??(w.d!=null?t+Number(w.d):w.offsets?.to/1000));if(!Number.isFinite(t)||!Number.isFinite(stop)||t<start-.1||stop<=t||stop>end+.1)continue;const rec={t:offset+Math.max(start,t),d:Math.min(end,stop)-Math.max(start,t),text:text.trim()};if(!(rec.d>0))continue;const prior=out[out.length-1];if(tokens&&prior&&!/^\s/.test(text)){prior.text+=rec.text;prior.d=rec.t+rec.d-prior.t;}else out.push(rec);}
  return out;
}
function clockSeconds(value){
  if(typeof value==='number')return Number.isFinite(value)?value:NaN;
  const s=String(value??'').trim().replace(',','.');
  if(!s)return NaN;
  if(/^[+-]?\d+(?:\.\d+)?$/.test(s))return Number(s);
  const m=/^([+-])?(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s);
  if(!m)return NaN;
  const sign=m[1]==='-'?-1:1;
  return sign*((+(m[2]||0))*3600+(+m[3])*60+(+m[4])+(m[5]?Number('0.'+m[5]):0));
}
function parseSegments(value,duration,offset=0,contextStart=0){
  const data=typeof value==='string'?JSON.parse(value.replace(/^\s*```(?:json)?\s*/,'').replace(/\s*```\s*$/,'')):value;
  const rows=Array.isArray(data)?data:data?.segments||data?.transcription;
  if(!Array.isArray(rows))throw Error('The model did not return timed speech. Use Offline or retry with an audio-capable model.');
  const isSpeech=s=>String(s?.text||'').trim()&&!/^\[(?:blank_audio|silence|music|no_speech)\]$/i.test(String(s.text).trim());
  if(!rows.some(isSpeech))return [];
  const total=Number.isFinite(Number(duration))&&Number(duration)>0?Number(duration):Infinity;
  const raw=rows.map(s=>{
    const start=clockSeconds(s.start??s.t??s.timestamps?.from??(s.offsets?.from/1000));
    const end=clockSeconds(s.end??s.timestamps?.to??(s.d!=null?start+Number(s.d):s.offsets?.to/1000));
    return {s,start,end,text:String(s.text||'').trim()};
  });
  // Some audio models answer in milliseconds (0..duration×1000) or as
  // "0:01.2" strings. Detect the unit once for the whole section.
  let scale=1,shift=0;
  const ends=raw.map(r=>r.end).filter(Number.isFinite).sort((a,b)=>a-b);
  const maxEnd=ends.length?ends[ends.length-1]:0;
  const lower=ends.length?ends[Math.floor((ends.length-1)*0.25)]:0;
  // Absolute milliseconds for a later section (e.g. 300500 for a clip that
  // starts at 300 s).
  if(contextStart>1&&Number.isFinite(total)&&lower>=(contextStart-2)*1000&&maxEnd<=(contextStart+total*1.6)*1000&&maxEnd>total*750){
    scale=1/1000;shift=contextStart;
  }else{
    if(Number.isFinite(total)&&lower>total*50&&maxEnd<=total*1000*1.25)scale=1/1000;
    // A model may answer with absolute video time for a later section instead
    // of the clip-relative times the prompt asks for. Shift those back.
    if(contextStart>1&&Number.isFinite(total)){
      const lo=lower*scale,hi=maxEnd*scale;
      if(lo>=contextStart-2&&hi<=contextStart+total*1.6&&hi>total*0.75)shift=contextStart;
    }
  }
  const out=[];
  for(const row of raw){
    if(!isSpeech(row.s))continue;
    let start=row.start*scale-shift,end=row.end*scale-shift;
    if(!Number.isFinite(start)||!Number.isFinite(end))continue;
    if(end<start){const swap=start;start=end;end=swap;}
    if(start<0)start=0;
    // A section may include a short overlap before/after its nominal range;
    // clamp it instead of failing the whole section over one stray cue.
    if(Number.isFinite(total)){
      if(start>total+0.75||end< -0.75)continue;
      if(end>total)end=total;
      if(start>=total)start=Math.max(0,total-0.01);
    }
    if(end<=start)continue;
    const words=parseWords(row.s,start,Math.min(end,total),offset);
    out.push({t:offset+Math.min(start,total),d:Math.min(end,total)-Math.min(start,total),text:row.text,...(words.length?{words,wordTiming:'engine'}:{})});
  }
  if(!out.length)throw Error('The model returned invalid timestamps. Retry or use Offline.');
  return out.sort((a,b)=>a.t-b.t);
}
function cleanConfig(config){
  const base=new URL(String(config?.base||''));if(!['http:','https:'].includes(base.protocol)||base.username||base.password)throw Error('Configure a valid AI endpoint in Settings → AI.');
  if(!config.model)throw Error('Choose an AI model in Settings → AI.');
  const headers={};for(const [key,value]of Object.entries(config.headers||{}))if(/^(x-opencode-session|api-key|x-api-key|anthropic-version|HTTP-Referer|X-Title)$/i.test(key))headers[key]=String(value).slice(0,300);
  const reason=['none','minimal','low','medium','high','xhigh'].includes(String(config?.reason||''))?String(config.reason):'';
  return {base:base.href.replace(/\/$/,''),model:String(config.model).slice(0,200),key:String(config.key||''),headers,format:config.format==='responses'?'responses':'chat',provider:String(config.provider||'custom'),reason};
}
async function cloudAudio(wav,config,duration,language,signal,{timed=true,start=0,translate=false}={}){
  const cfg=cleanConfig(config),data=(await fsp.readFile(wav)).toString('base64');
  const prompt=timed?'Transcribe the spoken words faithfully. Return ONLY JSON {"language":"language code","segments":[{"start":0.0,"end":2.4,"text":"spoken words"}]}. Times are seconds from the beginning of this '+duration.toFixed(3)+' second audio clip, never beyond its duration. Split at natural phrases, about 14 words each. Use [] when there is no speech. Do not invent words or describe music. '+(language&&language!=='auto'?'Speech language: '+language+'.':'Detect the spoken language.'):'Transcribe only the spoken words. Return only the transcript.';
  const audio={type:'input_audio',input_audio:{data,format:'wav'}};
  const instruction=prompt+(translate?' Translate all spoken languages into natural English, keeping every timestamp aligned with the original speech. Return English text, not the source-language wording.':'');
  const text=await cloudRequest(instruction,cfg,signal,{attachments:[audio],maxTokens:Math.min(16000,Math.max(2000,Math.ceil(duration*80)))});
  return timed?{segments:parseSegments(text,duration,0,start),language:(()=>{try{return JSON.parse(text.replace(/```(?:json)?|```/g,'')).language||language||'auto';}catch(_){return language||'auto';}})()}: {text};
}
async function cloudText(instruction,config,signal,{maxTokens=8000}={}){return cloudRequest(instruction,cleanConfig(config),signal,{maxTokens});}
async function cloudRequest(instruction,cfg,signal,{attachments=[],maxTokens=8000}={}){
  const anthropic=!attachments.length&&/(^|\.)anthropic\.com$/i.test(new URL(cfg.base).hostname),responseMode=!anthropic&&cfg.format==='responses';
  const body=responseMode?{model:cfg.model,max_output_tokens:maxTokens,input:[{type:'message',role:'user',content:[{type:'input_text',text:instruction},...attachments]}]}:{model:cfg.model,max_tokens:maxTokens,messages:[{role:'user',content:[{type:'text',text:instruction},...attachments]}]};
  const wire=eff=>{if(/opencode\.ai/.test(cfg.base))return eff==='none'?'minimal':eff==='xhigh'?'high':eff;if(/api\.openai\.com|openai\.azure\.com|cognitiveservices\.azure\.com/.test(cfg.base))return eff==='xhigh'?'high':eff;return eff;};
  const effort=anthropic?'':cfg.reason?wire(cfg.reason):(responseMode&&/opencode\.ai/.test(cfg.base)?'minimal':'');
  // Reasoning shares the output budget with the transcript; leave room for it.
  const room={minimal:512,low:2048,medium:4096,high:8192,xhigh:12288}[effort]||0,plain=responseMode?body.max_output_tokens:body.max_tokens;
  if(effort){if(responseMode){body.reasoning={effort};body.max_output_tokens=plain+room;}else{body.reasoning_effort=effort;body.max_tokens=plain+room;}}
  const controller=new AbortController(),abort=()=>controller.abort(signal.reason);signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(()=>controller.abort(Error('AI processing timed out. Resume to retry this section.')),180000);
  const send=async()=>{const response=await fetch(cfg.base+(anthropic?'/messages':responseMode?'/responses':'/chat/completions'),{method:'POST',headers:{'Content-Type':'application/json',...(cfg.key?(anthropic?{'x-api-key':cfg.key}:{Authorization:'Bearer '+cfg.key}):{}),...(anthropic?{'anthropic-version':'2023-06-01'}:{}),...cfg.headers},body:JSON.stringify(body),signal:controller.signal});return {response,raw:await response.text()};};
  try{
    stopped(signal);let {response,raw}=await send();let json;try{json=JSON.parse(raw);}catch(_){}
    // Models without reasoning support reject the field — retry bare.
    if(!response.ok&&response.status===400&&(body.reasoning||body.reasoning_effort)&&/reasoning|effort|thinking/i.test(raw)){
      delete body.reasoning;delete body.reasoning_effort;if(responseMode)body.max_output_tokens=plain;else body.max_tokens=plain;
      ({response,raw}=await send());json=null;try{json=JSON.parse(raw);}catch(_){}
    }
    if(!response.ok){const detail=String(json?.error?.message||json?.message||'').slice(0,300);throw Error('AI HTTP '+response.status+': '+(detail||(response.status===429?'Rate limited. Wait and resume.':'Request rejected. Check the provider and model, then resume to retry.')));}
    const text=plainResponse(json);if(!text)throw Error('The AI returned no text. Resume to retry this section.');
    return text;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
let audioCatalog, audioCatalogAt=0;
async function modelCatalog(){
  if(!audioCatalog||Date.now()-audioCatalogAt>900000){audioCatalogAt=Date.now();audioCatalog=fetch('https://models.dev/api.json',{signal:AbortSignal.timeout(15000)}).then(r=>r.ok?r.json():{}).catch(()=>{audioCatalogAt=0;return {};});}
  return audioCatalog;
}
function modelAudioStatus(entry,model){
  const inputs=entry?.modalities?.input;
  return speechModelIssue(model)?'unreliable':Array.isArray(inputs)?(inputs.includes('audio')?'audio':'unsupported'):'unknown';
}
function catalogEntry(catalog,provider,model){
  const id=provider==='gemini'?'google':String(provider);
  return catalog[id]?.models?.[model]||(id==='opencode-go'&&/-free$/.test(model)?catalog.opencode?.models?.[model]:undefined);
}
async function audioModels(provider,models){
  const catalog=await modelCatalog();
  return [...new Set(Array.isArray(models)?models.filter(m=>typeof m==='string').slice(0,2000):[])].map(model=>({model,status:modelAudioStatus(catalogEntry(catalog,provider,model),model)}));
}
async function capability(config,{probe=false,toolsDir,signal}={}){
  const cfg=cleanConfig(config);let inputs=null,source='provider metadata unavailable';
  const issue=speechModelIssue(cfg.model);if(issue)return {model:cfg.model,provider:cfg.provider,base:cfg.base,checkedAt:new Date().toISOString(),status:'unreliable',source:'Media transcription validation',warning:issue};
  try{
    const catalog=await modelCatalog();const entry=catalogEntry(catalog,cfg.provider,cfg.model);if(entry?.modalities?.input){inputs=entry.modalities.input;source='models.dev provider catalog';}
  }catch(_){}
  const report={model:cfg.model,provider:cfg.provider,base:cfg.base,checkedAt:new Date().toISOString(),status:inputs?(inputs.includes('audio')?'listed':'unsupported'):'unknown',inputs,source,warning:/muse-spark-1\.3/.test(cfg.model)?'Meta reports incomplete audio support for Muse Spark 1.3. Review transcripts for accuracy.':''};
  if(probe){
    const sample=path.join(toolsDir,'audio-check-jfk.wav');
    if(!fs.existsSync(sample))await download('https://raw.githubusercontent.com/ggml-org/whisper.cpp/master/samples/jfk.wav',sample,null,null,signal);
    try{const result=await cloudAudio(sample,cfg,11,'en',signal,{timed:false});const good=/country/i.test(result.text)&&/Americans/i.test(result.text);report.status=good?'verified':'inconclusive';report.sampleTranscript=result.text.slice(0,1500);report.source='Live public speech test';}
    catch(e){report.status='failed';report.error=safeError(e);report.source='Live public speech test';}
  }
  return report;
}
module.exports={createTools,run,cloudAudio,cloudText,parseSegments,parseWords,cleanConfig,capability,audioModels,modelAudioStatus,download,atomic,safeError,setupLock,speechModelIssue,MODEL,RELEASE};
