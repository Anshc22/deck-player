'use strict';
// Deterministic release checks. Registry entries must exist; missing coverage is never a pass.
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.resolve(__dirname,'..'),QA=path.join(ROOT,'test/qa');
const SUITE = [
  'qa-ai-allowance-core',
  'qa-catalog-9-core',
  'qa-cdn-breaker-core',
  'qa-fetch-public-core',
  'qa-chapter-position-core',
  'qa-description-chapters-core',
  'qa-dynamic-lists-core',
  'qa-home-upnext-core',
  'qa-live-preview-core',
  'qa-media-workflows-core',
  'qa-notification-queue-core',
  'qa-online-translation-core',
  'qa-reported-media-core',
  'qa-resource-diagnostics-core',
  'qa-scrobble-core',
  'qa-search-review-core',
  'qa-selected-extensions-core',
  'qa-state-machine-core',
  'qa-storyboard-history-core',
  'qa-transcription-state-core',
  'qa-state-machines-ui',
  'qa-catalog-9-ui',
  'qa-chapter-partial-ui',
  'qa-chapter-length-ui',
  'qa-chapter-window-ui',
  'qa-ai-chapters-retry-ui',
  'qa-ai-queue-memory-ui',
  'qa-ai-sort-ui',
  'qa-ai-openrouter-ui',
  'qa-ai-local-offline-ui',
  'qa-local-ai-chapters-ui',
  'qa-subtitle-fullscreen-ui',
  'qa-toast-artwork-ui',
  'qa-queue-auto-remove-ui',
  'qa-skip-markers-ui',
  'qa-local-series-speed-ui',
  'qa-local-default-speed-ui',
  'qa-library-hover-stable-ui',
  'qa-chat-lock-ui',
  'qa-layout-stable-ui',
  'qa-transcript-window-ui',
  'qa-net-outliers-ui',
  'qa-video-details-refresh-ui',
  'qa-explicit-slot-focus-ui',
  'qa-tooltip-autohide-ui',
  'qa-layout-ad-fullscreen-ui',
  'qa-scroll-preserve-ui',
  'qa-link-menu-new-slot-ui',
  'qa-settings-pages-ui'
];
const PER_TEST_MS=180*1000;
function list(env=process.env){
 const parse=value=>(value||'').split(',').map(name=>name.trim()).filter(Boolean),only=parse(env.QA_GATE_ONLY),skip=new Set(parse(env.QA_GATE_SKIP));
 for(const name of [...SUITE,...only,...skip]){if(!/^qa-[a-z0-9-]+$/.test(name)||!fs.existsSync(path.join(QA,name+'.js')))throw Error('QA test is missing or invalid: '+name);}
 const names=[...new Set((only.length?only:SUITE).filter(name=>!skip.has(name)))];if(!names.length)throw Error('No QA tests selected');return names;
}
function killTree(pid){try{if(process.platform==='win32')cp.execFileSync('taskkill',['/PID',String(pid),'/T','/F'],{stdio:'ignore',windowsHide:true});else process.kill(-pid,'SIGKILL');}catch(_) {}}
function runOne(name,files=[name],core=false,jobOut=null){return new Promise(resolve=>{
 const out=path.resolve(ROOT,process.env.QA_GATE_OUTPUT||'test/output/qa-gate'),logs=path.join(out,'logs');fs.mkdirSync(logs,{recursive:true});const log=fs.createWriteStream(path.join(logs,name+'.log'));
 const started=Date.now(),args=['--require',path.join(QA,'lib/silent-electron.js'),...(core?['--test','--test-reporter=spec']:[]),...files.map(file=>path.join(QA,file+'.js'))];
 // UI jobs run concurrently (QA_GATE_JOBS): each gets its own output dir + profile so
 // suites that default to shared paths (media-workflows profile) cannot collide.
 const jobEnv=jobOut?{DECK_AUDIT_OUTPUT:jobOut,DECK_TEST_PROFILE:path.join(jobOut,'profile')}:{};
 const child=cp.spawn(process.execPath,args,{cwd:ROOT,env:{...process.env,...jobEnv,DECK_SKIP_UPDATE:'1'},windowsHide:true,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});
 let tail='',timedOut=false,settled=false;const capture=data=>{log.write(data);tail=(tail+data).slice(-1024*1024);};
 child.stdout.on('data',capture);child.stderr.on('data',capture);
 const finish=(code,error)=>{if(settled)return;settled=true;clearTimeout(timer);const done=()=>{const fails=tail.split('\n').filter(line=>/^FAIL\b/.test(line));resolve({name,files,ok:!error&&!timedOut&&code===0&&!fails.length,code,timedOut,ms:Date.now()-started,error:error?.message,tail:tail.split('\n').filter(Boolean).slice(-12).join('\n')});};log.end(done);};
 const timer=setTimeout(()=>{timedOut=true;capture('\n[gate] Test exceeded its three-minute limit.\n');killTree(child.pid);},PER_TEST_MS);
 child.once('error',error=>finish(null,error));child.once('close',code=>finish(code));
 });}
async function main(){
 if(process.argv.includes('--list')){for(const name of list())console.log(name);return;}
 if(process.env.DECK_SKIP_QA_GATE==='1'){console.warn('[qa-gate] SKIPPED by explicit emergency override; this build is not verified.');return;}
 const names=list(),out=path.resolve(ROOT,process.env.QA_GATE_OUTPUT||'test/output/qa-gate');fs.mkdirSync(out,{recursive:true});process.env.DECK_AUDIT_OUTPUT||=path.join(out,'app');fs.mkdirSync(process.env.DECK_AUDIT_OUTPUT,{recursive:true});
 cp.execFileSync(process.execPath,[path.join(__dirname,'build-renderer.js')],{cwd:ROOT,stdio:'inherit',windowsHide:true});
 // Distinct URLs share immutable silent fixture bytes; no repeated media copies.
 const perfFixture=path.join(QA,'lib/performance-fixture.js');
 let fixture=null;
 if(fs.existsSync(perfFixture)){
  fixture=require(perfFixture).prepare({width:320,height:180,rate:15,seconds:20}).fixture;
  for(const name of ['audit-video.mp4','audit-second.mp4']){const target=path.join(process.env.DECK_AUDIT_OUTPUT,name);if(!fs.existsSync(target))try{fs.linkSync(fixture,target);}catch(_){fs.copyFileSync(fixture,target);}}
 }
 const cores=names.filter(name=>name.endsWith('-core')),ui=names.filter(name=>!name.endsWith('-core')),jobs=[...(cores.length?[{name:'core',files:cores,core:true}]:[]),...ui.map(name=>({name,files:[name]}))],results=[];
 console.log('[qa-gate] '+names.length+' test files in '+jobs.length+' isolated groups');
 // Per-UI-job output dirs under the shared audit root, each with the perf fixture
 // hard-linked in, so concurrent boots never share a profile or verification file.
 const appRoot=process.env.DECK_AUDIT_OUTPUT;
 const jobOutOf=name=>path.join(appRoot,name);
 for(const name of ui){const dir=jobOutOf(name);fs.mkdirSync(dir,{recursive:true});
  // Fresh profile per suite per run: job dirs persist across gate runs, and suites
  // that do not wipe their own profile (qa-transcript-window-ui) then run on dirty
  // localStorage from the previous run and flake on seeded-state assertions.
  fs.rmSync(path.join(dir,'profile'),{recursive:true,force:true});
  if(fs.existsSync(perfFixture)){for(const fn of ['audit-video.mp4','audit-second.mp4']){const target=path.join(dir,fn);if(!fs.existsSync(target))try{fs.linkSync(fixture,target);}catch(_){fs.copyFileSync(fixture,target);}}}}
 const JOBS=Math.max(1,parseInt(process.env.QA_GATE_JOBS||'2',10)||2);
 const totalGroups=jobs.length;
 const record=result=>{results.push(result);console.log((result.ok?'PASS ':'FAIL ')+result.name+' ('+(result.ms/1000).toFixed(1)+'s)');if(!result.ok)console.log(result.tail);fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({at:new Date().toISOString(),complete:results.length===totalGroups,testFiles:names.length,results},null,2));};
 if(cores.length)record(await runOne('core',cores,true));
 let nextUi=0;
 await Promise.all(Array.from({length:Math.min(JOBS,ui.length)},async()=>{while(nextUi<ui.length){const name=ui[nextUi++];record(await runOne(name,[name],false,jobOutOf(name)));}}));
 // One sequential retry for failed UI jobs (QA_GATE_RETRIES, default 1): parallel
 // load flakes (caption/timing races) recover alone; deterministic failures fail
 // twice and stay red. Retries run sequentially so a retry never contends.
 const RETRIES=Math.max(0,parseInt(process.env.QA_GATE_RETRIES||'1',10)||0);
 for(let attempt=0;attempt<RETRIES;attempt++){
  const failedIdx=results.map((x,i)=>[x,i]).filter(([x])=>!x.ok&&x.name!=='core');
  if(!failedIdx.length)break;
  for(const [old,i] of failedIdx){
   console.log('[qa-gate] RETRY '+old.name+' (attempt '+(attempt+2)+') after failure');
   const logsDir=path.join(out,'logs');
   const curLog=path.join(logsDir,old.name+'.log');
   const prevLog=path.join(logsDir,old.name+'.attempt'+(attempt+1)+'.log');
   try{if(fs.existsSync(curLog))fs.renameSync(curLog,prevLog);}catch(_){}
   fs.rmSync(path.join(jobOutOf(old.name),'profile'),{recursive:true,force:true});
   const again=await runOne(old.name,old.files,false,jobOutOf(old.name));
   again.attempts=(old.attempts||1)+1;
   results[i]=again;
   console.log((again.ok?'PASS ':'FAIL ')+again.name+' retry ('+(again.ms/1000).toFixed(1)+'s)');
   if(!again.ok)console.log(again.tail);
   fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({at:new Date().toISOString(),complete:results.length===totalGroups,testFiles:names.length,results},null,2));
  }
 }
 results.sort((a,b)=>jobs.findIndex(j=>j.name===a.name)-jobs.findIndex(j=>j.name===b.name));
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({at:new Date().toISOString(),complete:true,testFiles:names.length,results},null,2));
 if(results.some(result=>!result.ok))process.exitCode=1;
 console.log('[qa-gate] '+results.filter(result=>result.ok).length+'/'+results.length+' groups passed.');
}
module.exports={SUITE,list,runOne};if(require.main===module)main().catch(error=>{console.error('[qa-gate] '+error.stack);process.exitCode=1;});
