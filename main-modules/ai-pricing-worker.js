'use strict';
// Public metadata only. Parsing the catalog/HTML stays off the Electron main
// and renderer threads. No prompts, usage records, auth headers or keys leave.
const {parentPort,workerData}=require('node:worker_threads'),fs=require('node:fs'),path=require('node:path'),{normalizeCost,parseGoPrices}=require('./ai-pricing');
const CATALOG='https://models.dev/api.json',GO='https://opencode.ai/v2/docs/console/go/',DAY=86400000;
const clean=s=>String(s||'').replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/gi,'').toLowerCase();
async function readWeb(url){const r=await fetch(url,{headers:{'User-Agent':'DeckPlayer/1.3.7','Accept':url===CATALOG?'application/json':'text/html'},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Public price source returned HTTP '+r.status);const reader=r.body.getReader(),chunks=[];let size=0;while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>30*1024*1024){await reader.cancel();throw Error('Public price source exceeded its size limit.');}chunks.push(Buffer.from(value));}return Buffer.concat(chunks).toString('utf8');}
(async()=>{let cache=null,warning='';try{cache=JSON.parse(await fs.promises.readFile(workerData.file,'utf8'));if(cache.version!==1||Date.now()-cache.at>DAY||workerData.force)cache=null;}catch(_){}
 cache||={version:1,at:Date.now(),providers:{}};
 const official=request=>request.provider==='opencode-go'?cache.go?.prices[cache.go.names[request.model]||clean(cache.providers[request.provider]?.models[request.model]?.name||request.model)]:null;
 // Go's own pricing page is sufficient for its models. Avoid downloading and
 // parsing the entire multi-provider catalog for the common Go-only case.
 if(workerData.requests.some(r=>r.provider==='opencode-go')&&(!cache.go||Date.now()-cache.go.at>DAY)){try{cache.go=parseGoPrices(await readWeb(GO));}catch(_){warning='OpenCode Go pricing page is unavailable; catalog rates are used when available.';}}
 if(workerData.requests.some(r=>!official(r)?.rates)&&!Object.keys(cache.providers).length){try{const full=JSON.parse(await readWeb(CATALOG));for(const[id,p]of Object.entries(full)){const models={};for(const[mid,m]of Object.entries(p.models||{})){const cost=normalizeCost(m.cost);if(cost)models[mid]={name:m.name||mid,...cost};}cache.providers[id]={doc:/^https:\/\//.test(p.doc||'')?p.doc:null,api:p.api,models};}cache.at=Date.now();}catch(_){warning='The public model-price catalog is unavailable.';}}
 const quotes=[];for(const request of workerData.requests){const p=cache.providers[request.provider],m=p?.models[request.model],go=official(request);const cost=go?.rates?go:m;if(!cost?.rates)continue;
  if(request.endpoint&&!require('./ai-pricing').provider(request))continue;
  if(request.endpoint&&p?.api){try{if(new URL(request.endpoint).hostname!==new URL(p.api).hostname)continue;}catch(_){continue;}}
  let allowed=require('./ai-pricing').hosts[request.provider]||[];if(p?.api){try{allowed=[...new Set([...allowed,new URL(p.api).hostname])];}catch(_){}}
  quotes.push({provider:request.provider,model:request.model,hosts:allowed,rates:cost.rates,tiers:(cost.tiers||[]).sort((a,b)=>a.above-b.above),source:go?.rates?'OpenCode Go published pricing':'Models.dev provider price catalog',sourceURL:go?.rates?GO:CATALOG,providerURL:p?.doc||null,checkedAt:go?.rates?(cache.go.at||cache.at):cache.at});
 }
 if(Object.keys(cache.providers).length||cache.go)try{await fs.promises.mkdir(path.dirname(workerData.file),{recursive:true});const tmp=workerData.file+'.tmp';await fs.promises.writeFile(tmp,JSON.stringify(cache));await fs.promises.rename(tmp,workerData.file);}catch(_){}
 parentPort.postMessage({quotes,warning});
})().catch(()=>parentPort.postMessage({error:'Web pricing could not be loaded.'}));
