(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckHistoryCore=api;})(typeof window==='object'?window:globalThis,function(){
'use strict';
// Pure aggregation kernel shared by the background worker and deterministic QA.
function model(input,options){
 const HS_DAY=86400000;let hsIdentityMemo=null;
 const hsMs=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):0;
 const hsDay=at=>{const d=new Date(at);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
 const hsOrdinal=day=>{const a=String(day).split('-').map(Number);return Date.UTC(a[0],a[1]-1,a[2])/HS_DAY;};
 const hsDate=day=>{const a=String(day).split('-').map(Number);return new Date(a[0],a[1]-1,a[2]);};
 const deckHist={days:input.days},hsEntries=day=>input.entries[day]||[];
 const hsAiMode=()=>input.ai,hsAiEntryKey=e=>e?.aiKey||e?.mediaKey||'';
 const hsAiPath=key=>input.paths[key]||[],hsAiGroupName=key=>hsAiPath(key).join(' \u203a ');
 const localStorage={getItem:()=>input.aiLevel},deckVinfoGet=url=>input.uploads[url]?{pubMs:input.uploads[url]}:null;
 const deckWatchSnapshot=()=>input.finished,deckWatchInfo=url=>({done:!!input.finished[url]}),deckWarn=()=>{};
  function calculate(options) {
    const priorMemo=hsIdentityMemo;hsIdentityMemo=new Map();try{
    const o=options||{},today=hsDay(o.now||Date.now()),allDays=Object.keys(deckHist.days||{}).filter(k=>/^\d{4}-\d\d-\d\d$/.test(k)).sort();
    const selected=o.days&&o.days.length?new Set(o.days):null,selection=selected?Array.from(selected).sort():[];
    const from=selection[0]||o.from||allDays[0]||today,to=selection.at(-1)||o.to||today;
    const keys=allDays.filter(k=>k>=from&&k<=to&&(!selected||selected.has(k))),q=String(o.q||'').trim().toLowerCase();
    let entries=[];keys.forEach(k=>entries.push(...hsEntries(k)));
    entries=entries.filter(e=>(!o.plat||o.plat==='all'||e.plat===o.plat)&&(!q||(e._searchText||(e.name+' '+e.title+' '+e.url).toLowerCase()).includes(q)));
    const mode=['active','audible'].includes(o.mode)?o.mode:'all',attention={allMs:0,activeMs:0,audibleMs:0,classifiedMs:0,unclassifiedMs:0};
    entries.forEach(e=>{attention.allMs+=e.ms;attention.activeMs+=Math.min(e.ms,hsMs(e.attention?.active?.ms));attention.audibleMs+=Math.min(e.ms,hsMs(e.attention?.audible?.ms));attention.classifiedMs+=Math.min(e.ms,hsMs(e.attention?.coveredMs));});
    attention.unclassifiedMs=attention.allMs-attention.classifiedMs;
    if(mode!=='all')entries=entries.map(e=>Object.assign({},e,{ms:0,hours:{},categories:{},sessions:{},typeMs:{},estimatedMs:0},e.attention?.[mode]||{})).filter(e=>e.ms>0);
    const groups=new Map(),streams=new Map(),days={},byPlat={},byType={},hours=Array(24).fill(0),categories={},sessions=new Map();
    const aiOn=o.ai!=null?!!o.ai:hsAiMode(),aiWaiting=new Set();
    let total=0,legacyMs=0,estimatedMs=0,wallMs=0;const wallDays={};
    entries.forEach(e=>{
      total+=e.ms;days[e.day]=hsMs(days[e.day])+e.ms;byPlat[e.plat]=hsMs(byPlat[e.plat])+e.ms;
      Object.entries(e.typeMs||{[e.type]:e.ms}).forEach(([type,ms])=>{byType[type]=hsMs(byType[type])+hsMs(ms);});
      if(e.legacy)legacyMs+=e.ms;estimatedMs+=hsMs(e.estimatedMs);
      // AI categories regroup every item; until an item is classified it stays
      // in its channel group.
      const aiLevel=o.aiLevel||localStorage.getItem('deck_hist_ai_level')||'subtopic';
      const aiKey=hsAiEntryKey(e),cat=aiOn&&aiKey?hsAiGroupName(aiKey,aiLevel):'';
      if(aiOn&&!cat&&aiKey)aiWaiting.add(aiKey);
      const gk=cat?'cat:'+cat.toLowerCase():e.key;
      let g=groups.get(gk);if(!g){g=cat?{key:gk,name:cat,url:'',known:true,ai:true,plat:e.plat,plats:new Set(),folderPath:'',ms:0,days:new Set(),streams:new Map(),first:e.day,last:e.day}:{key:e.key,name:e.name,url:e.channelUrl,known:e.known,plat:e.plat,plats:new Set(),folderPath:e.folderPath||'',ms:0,days:new Set(),streams:new Map(),first:e.day,last:e.day};groups.set(gk,g);}
      g.plats.add(e.plat);if(g.plats.size>1)g.plat='mixed';
      if(cat)g.path=hsAiPath(aiKey,aiLevel);
      g.ms+=e.ms;g.days.add(e.day);g.first=g.first<e.day?g.first:e.day;g.last=g.last>e.day?g.last:e.day;
      const sk=e.recordKey||e.mediaKey;
      let s=g.streams.get(sk);if(!s){s={key:sk,aiKey,url:e.url,title:e.title,type:e.type,plat:e.plat,channel:e.known?e.name:'',ms:0,days:new Set(),first:e.day,last:e.day,legacyMs:0,channelOnly:!!e.channelOnly,broadcastAt:e.broadcastAt||0,historicalLive:e.historicalLive,recordedTitle:e.recordedTitle,day:e.day,categories:{}};g.streams.set(sk,s);}
      Object.entries(e.categories||{}).forEach(([name,ms])=>{s.categories[name]=hsMs(s.categories[name])+hsMs(ms);});
      const viewedAt=Number(e.last)||Date.parse(e.day)||0;
      let uploadedAt=0;try{if(!e.channelOnly)uploadedAt=Number(deckVinfoGet(e.url)?.pubMs)||0;}catch(_){}
      s.viewedAt=Math.max(s.viewedAt||0,viewedAt);s.uploadedAt=Math.max(s.uploadedAt||0,uploadedAt);
      g.viewedAt=Math.max(g.viewedAt||0,viewedAt);g.uploadedAt=Math.max(g.uploadedAt||0,uploadedAt);
      s.ms+=e.ms;s.days.add(e.day);s.first=s.first<e.day?s.first:e.day;s.last=s.last>e.day?s.last:e.day;if(e.legacy)s.legacyMs+=e.ms;
      streams.set(sk,e);
      Object.entries(e.hours||{}).forEach(([h,v])=>{if(+h>=0&&+h<24)hours[+h]+=hsMs(v);});
      Object.entries(e.categories||{}).forEach(([k,v])=>{categories[k]=hsMs(categories[k])+hsMs(v);});
      Object.entries(e.sessions||{}).forEach(([id,r])=>{const prev=sessions.get(id)||{ms:0,first:r.first,last:r.last};prev.ms+=hsMs(r.ms);prev.first=Math.min(prev.first,r.first);prev.last=Math.max(prev.last,r.last);sessions.set(id,prev);});
    });
    if(mode==='all'&&!q&&(!o.plat||o.plat==='all')) {
      // Original platform totals are still trustworthy when older labels lack
      // a channel/platform identity. Never assign those labels speculatively.
      const original={};keys.forEach(k=>{const d=deckHist.days[k];Object.entries(d.byPlat||{}).forEach(([p,n])=>{original[p]=hsMs(original[p])+hsMs(n);});wallMs+=hsMs(d.wallMs);if(hsMs(d.wallMs))wallDays[k]=hsMs(d.wallMs);});
      const pt=Object.values(original).reduce((n,x)=>n+x,0);
      if(pt<=total+1&&pt>0){Object.keys(byPlat).forEach(k=>delete byPlat[k]);Object.assign(byPlat,original);if(total>pt)byPlat.other=hsMs(byPlat.other)+total-pt;}
    }
    const active=Object.keys(days).sort(),calendarDays=selected?selected.size:Math.max(1,hsOrdinal(to)-hsOrdinal(from)+1),weekday=Array(7).fill(0);
    active.forEach(k=>weekday[hsDate(k).getDay()]+=days[k]);
    let longestStreak=0,run=0,prev=null;active.forEach(k=>{const n=hsOrdinal(k);run=prev!=null&&n===prev+1?run+1:1;longestStreak=Math.max(longestStreak,run);prev=n;});
    let currentStreak=0,cursor=hsOrdinal(today);const activeSet=new Set(active.map(hsOrdinal));if(!activeSet.has(cursor))cursor--;while(activeSet.has(cursor)){currentStreak++;cursor--;}
    const orderedDays=active.slice().sort((a,b)=>days[b]-days[a]),orderedGroups=Array.from(groups.values()).sort((a,b)=>b.ms-a.ms),sessionList=Array.from(sessions.values());
    const measuredSessions=sessionList.reduce((n,s)=>n+s.ms,0),knownStreams=Array.from(streams.values()).filter(e=>e.url&&!e.channelOnly);
    const watchSnapshot=deckWatchSnapshot();
    let finished=0;knownStreams.forEach(e=>{if(e.type==='live')return;try{if(deckWatchInfo(e.url,watchSnapshot)?.done)finished++;}catch(err){ if (typeof deckWarn === 'function') deckWarn('185-history-model:246', err); }});
    let previousMs=null;
    if(!selected||selected.size===hsOrdinal(to)-hsOrdinal(from)+1){previousMs=0;const lo=hsOrdinal(from)-calendarDays,hi=hsOrdinal(from)-1;allDays.filter(k=>hsOrdinal(k)>=lo&&hsOrdinal(k)<=hi).forEach(k=>hsEntries(k).forEach(e=>{if((!o.plat||o.plat==='all'||e.plat===o.plat)&&(!q||(e.name+' '+e.title+' '+e.url).toLowerCase().includes(q)))previousMs+=mode==='all'?e.ms:hsMs(e.attention?.[mode]?.ms);}));}
    const model={total,mode,attention,groups:orderedGroups,streams:Array.from(streams.values()),entries,days,byPlat,byType,hours,categories,weekday,from,to,calendarDays,activeDays:active.length,
      avgActive:active.length?total/active.length:0,avgDay:total/calendarDays,avgStream:streams.size?total/streams.size:0,
      knownChannels:orderedGroups.filter(g=>g.known).length,unidentified:orderedGroups.filter(g=>!g.known).length,distinctStreams:knownStreams.length,
      ai:aiOn,aiCategories:orderedGroups.filter(g=>g.ai).length,aiWaiting:aiWaiting.size,
      longestStreak,currentStreak,busiestDay:orderedDays[0]||null,busiestMs:orderedDays.length?days[orderedDays[0]]:0,
      first:active[0]||null,last:active.at(-1)||null,legacyMs,estimatedMs,wallMs,wallDays,sessionCount:sessions.size,avgSession:sessions.size?measuredSessions/sessions.size:0,
      longestSession:sessionList.reduce((n,s)=>Math.max(n,s.ms),0),trackedMs:hours.reduce((n,x)=>n+x,0),finished,previousMs};
    Object.defineProperty(model,'watchSnapshot',{value:watchSnapshot});return model;
    }finally{hsIdentityMemo=priorMemo;}
  }
return calculate(options);
}
return {model};
});
