'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const directory=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/audit-20261026','performance');
const reportFile=path.join(directory,(process.env.DECK_PERF_LABEL||'latest')+'.json');
const compositorFile=path.join(directory,'video-compositor.json');
if(!fs.existsSync(reportFile)||!fs.existsSync(compositorFile)){
  console.error('Performance audit baseline missing in '+directory+' (expected '+path.basename(reportFile)+' and video-compositor.json). Run the performance capture harness or set DECK_AUDIT_OUTPUT.');
  process.exit(1);
}
const report=JSON.parse(fs.readFileSync(reportFile,'utf8'));
const compositor=JSON.parse(fs.readFileSync(compositorFile,'utf8'));
const control=compositor.results.find(r=>r.name==='Bare Electron four videos control');assert.ok(control,'bare Electron control must be measured');
const checks=[];
function check(name,test){try{test();checks.push({name,ok:true});console.log('PASS '+name);}catch(e){checks.push({name,ok:false,error:e.message});console.error('FAIL '+name+': '+e.message);}}
const dropped=videos=>videos.reduce((n,v)=>n+v.dropped,0)/Math.max(1,videos.reduce((n,v)=>n+(v.total??v.frames),0));
check('platform control is valid',()=>{assert.deepEqual(compositor.errors,[]);assert.ok(control.fps>0&&control.videos.length===4&&control.videos.every(v=>v.frames>150));});
for(const name of ['empty-idle','library-idle','library-scroll','four-720p30','four-video-library-scroll','minimized','after-close'])assert.ok(report.scenarios.some(s=>s.name===name),'missing scenario '+name);
for(const s of report.scenarios){
 if(s.hidden){check(s.name+' keeps requested background playback active',()=>{assert.ok(s.visibility?.hostHidden);assert.ok(s.videos.every(v=>!v.paused&&v.total>100));});continue;}
 const video=s.videos.length>0;
 check(s.name+' frame pacing',()=>{assert.ok(s.ui.fps>=(video?control.fps*.9:50),JSON.stringify(s.ui));assert.ok(s.ui.frameMs.p95<=(video?control.p95*1.25:35),JSON.stringify(s.ui));});
 check(s.name+' avoids repeated main-thread stalls',()=>{assert.ok(s.ui.longTaskCount<=3,JSON.stringify(s.ui));assert.ok(s.ui.longTasks.max<150,JSON.stringify(s.ui));});
 if(video)check(s.name+' matches platform video delivery',()=>{assert.ok(s.videos.every(v=>!v.paused&&v.total>200));assert.ok(dropped(s.videos)<=dropped(control.videos)+.03,'dropped fraction '+dropped(s.videos)+' vs control '+dropped(control.videos));});
 if(/^(empty-idle|library-idle|after-close)$/.test(s.name))check(s.name+' bounded idle CPU',()=>assert.ok(s.appCPU.mean<2,'Electron aggregate CPU '+s.appCPU.mean));
}
check('renderer has no application errors',()=>assert.deepEqual(report.errors,[]));
fs.writeFileSync(path.join(directory,'gates.json'),JSON.stringify({checks,control:{fps:control.fps,p95:control.p95,droppedFraction:dropped(control.videos)},budgets:{idleFPS:50,idleFrameP95ms:35,videoFPSFractionOfControl:.9,videoP95FractionOfControl:1.25,maxLongTaskMs:150,maxLongTaskCount:3,idleCPUpct:2}},null,2));
assert.ok(checks.every(c=>c.ok),'performance budgets failed; review the measured report');
