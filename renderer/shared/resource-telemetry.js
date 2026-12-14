(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckResourceTelemetry=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  const processMemory=proc=>proc.memory?proc.memory.mb:proc.mb;
  function memory(info={}){
    if(finite(info.privateBytes))return {mb:info.privateBytes/1024,kind:'private',source:'Electron privateBytes'};
    if(finite(info.workingSetSize))return {mb:info.workingSetSize/1024,kind:'working-set',source:'Electron workingSetSize'};
    return {mb:null,kind:'unavailable',source:'OS measurement unavailable'};
  }
  function summary(procs=[],helpers=[]){
    const measurements=[...procs.map(proc=>proc.memory||{mb:proc.mb,kind:'legacy',source:'Legacy process reading'}),...helpers.map(helper=>helper.memory||{mb:helper.mb,kind:'working-set',source:'OS helper working set'})];
    const available=measurements.filter(row=>finite(row.mb)),kinds=[...new Set(available.map(row=>row.kind))],gpu=procs.filter(proc=>proc.type==='GPU');
    return {memoryMB:available.length?available.reduce((sum,row)=>sum+row.mb,0):null,memoryKind:kinds.length===1?kinds[0]:kinds.length?'mixed':'unavailable',missingMemory:measurements.length-available.length,measuredProcesses:available.length,processes:procs.length+helpers.length,cpu:procs.length&&procs.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu))?procs.reduce((sum,proc)=>sum+proc.cpu,0):null,gpu:{processCPU:gpu.length&&gpu.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu))?gpu.reduce((sum,proc)=>sum+proc.cpu,0):null,processMemoryMB:gpu.length&&gpu.every(proc=>finite(processMemory(proc)))?gpu.reduce((sum,proc)=>sum+processMemory(proc),0):null,utilization:null,vramMB:null}};
  }
  function rows(sample){
    if(!sample)return [];const shares=new Map();for(const row of sample.rows||[])for(const pid of new Set(row.procs||[]))shares.set(pid,(shares.get(pid)||0)+1);
    const procs=new Map((sample.snapshot?.procs||[]).map(proc=>[proc.pid,proc]));
    return (sample.rows||[]).map(row=>{
      const pids=[...new Set(row.procs||[])],shared=pids.some(pid=>shares.get(pid)>1),found=pids.map(pid=>procs.get(pid)),missing=!pids.length||found.some(proc=>!proc),cpuAvailable=!missing&&found.every(proc=>proc.cpuAvailable!==false&&finite(proc.cpu)),memoryAvailable=!missing&&found.every(proc=>finite(processMemory(proc))),main=(sample.snapshot?.procs||[]).find(proc=>proc.owners?.some(owner=>owner.kind==='main'));
      const cpuKind=row.asleep?'suspended':row.inMain?(main&&main.cpuAvailable!==false&&finite(main.cpu)?'estimated':'unavailable'):!cpuAvailable?'unavailable':shared?'shared':'measured';
      const memoryKind=row.asleep?'suspended':row.inMain?'shared':!memoryAvailable?'unavailable':shared?'shared':'measured';
      return {...row,cpuKind,memoryKind,cpuLabel:cpuKind==='estimated'?'Estimated share of Deck window CPU':cpuKind==='shared'?'Allocated share of shared process CPU':cpuKind==='measured'?'Measured associated process CPU':cpuKind==='suspended'?'Suspended':'CPU attribution unavailable',memoryLabel:row.inMain?'Included in Deck window; per-player memory unavailable':memoryKind==='shared'?'Allocated share of shared process memory':memoryKind==='measured'?'Measured associated process memory':memoryKind==='suspended'?'Player released; caches may remain':'Memory attribution unavailable',gpuKind:'unavailable',gpuLabel:'Per-slot GPU utilization and VRAM unavailable. GPU-process CPU is CPU work, not GPU utilization.',memorySources:[...new Set(found.filter(Boolean).map(proc=>proc.memory?.kind||'legacy'))],sharedWith:shared?[...new Set(pids.flatMap(pid=>(sample.rows||[]).filter(other=>other.slot!==row.slot&&(other.procs||[]).includes(pid)).map(other=>other.slot)))]:[]};
    });
  }
  function topologyChanges(before,after){
    if(!before)return ['Recording started'];const events=[];
    const previous=new Map(before.players.map(row=>[row.slot,row])),next=new Map(after.players.map(row=>[row.slot,row]));
    for(const [slot,row]of next){const old=previous.get(slot),name='Slot '+(slot+1);if(!old)events.push(name+' player opened');else if(old.token!==row.token)events.push(name+' player replaced');else if(old.asleep!==row.asleep)events.push(name+(row.asleep?' suspended':' resumed'));else if(old.paused!==row.paused)events.push(name+(row.paused?' paused':' playing'));}
    for(const slot of previous.keys())if(!next.has(slot))events.push('Slot '+(slot+1)+' player closed');
    const oldSurfaces=new Map(before.surfaces.map(row=>[row.id,row.label])),newSurfaces=new Map(after.surfaces.map(row=>[row.id,row.label]));
    for(const [id,label]of newSurfaces)if(!oldSurfaces.has(id))events.push(label+' opened');for(const [id,label]of oldSurfaces)if(!newSurfaces.has(id))events.push(label+' closed');return events;
  }
  function normalizeTrend(input,now=Date.now()){
    if(!Array.isArray(input))return [];
    return input.filter(row=>row&&finite(row.at)&&row.at<=now+1000&&now-row.at<=86400000&&finite(row.memoryMB??row.privateMB)).map(row=>({at:row.at,memoryMB:row.memoryMB??row.privateMB,memoryKind:String(row.memoryKind||'legacy').slice(0,40),partial:Math.max(0,Number(row.partial)||0),heapMB:finite(row.heapMB??row.rendererHeapMB)?row.heapMB??row.rendererHeapMB:null,players:Math.max(0,Math.floor(Number(row.players)||0)),loaded:Math.max(0,Math.floor(Number(row.loaded??row.slots)||0)),paused:Math.max(0,Math.floor(Number(row.paused)||0)),asleep:Math.max(0,Math.floor(Number(row.asleep)||0)),surfaces:Math.max(0,Math.floor(Number(row.surfaces)||0)),processes:Math.max(0,Math.floor(Number(row.processes)||0)),session:String(row.session||'legacy').slice(0,80),event:String(row.event||'').slice(0,800),closed:Math.max(0,Number(row.closed)||0),beforeMemoryMB:finite(row.beforeMemoryMB)?row.beforeMemoryMB:null})).sort((a,b)=>a.at-b.at).slice(-2880);
  }
  function appendTrend(input,entry){const rows=normalizeTrend([...input,entry],entry.at),sizes=rows.map(row=>JSON.stringify(row).length+1);let bytes=1+sizes.reduce((sum,size)=>sum+size,0),start=0;while(bytes>1200000&&start<rows.length-1)bytes-=sizes[start++];return rows.slice(start);}
  function retained(rows){
    const latest=rows.at(-1);if(!latest||latest.partial)return null;
    const close=rows.slice().reverse().find(row=>row.closed&&row.session===latest.session&&row.memoryKind===latest.memoryKind&&finite(row.beforeMemoryMB));if(!close)return null;
    const interval=rows.filter(row=>row.at>=close.at&&row.session===latest.session);if(interval.some(row=>row.partial||row.memoryKind!==latest.memoryKind))return null;
    return {elapsed:Math.max(0,(latest.at-close.at)/1000),deltaMB:latest.memoryMB-close.beforeMemoryMB,afterMB:latest.memoryMB,stable:interval.every(row=>row.players<=close.players&&row.surfaces<=close.surfaces),at:close.at};
  }
  return {memory,summary,rows,topologyChanges,normalizeTrend,appendTrend,retained};
});
