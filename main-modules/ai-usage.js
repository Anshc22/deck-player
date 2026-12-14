'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const usageInfo=require('../renderer/shared/ai-usage');
const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const text=v=>String(v||'').replace(/[\x00-\x1f]/g,' ').slice(0,160);
function tokens(json,protocol){
 const u=json?.usage||json?.response?.usage;if(!u||typeof u!=='object')return {reported:false,input:null,output:null,total:null,cached:null,cacheWrite:null,reasoning:null,costUSD:null};
 const cached=number(u.cache_read_input_tokens??u.input_tokens_details?.cached_tokens??u.prompt_tokens_details?.cached_tokens??u.prompt_cache_hit_tokens);
 const cacheWrite=number(u.cache_creation_input_tokens??u.input_tokens_details?.cache_write_tokens??u.prompt_tokens_details?.cache_write_tokens);
 let input=number(u.input_tokens??u.prompt_tokens),output=number(u.output_tokens??u.completion_tokens);
 if(protocol==='messages'&&input!=null)input+=(cached||0)+(cacheWrite||0);
 return {reported:true,input,output,total:number(u.total_tokens)??(input!=null&&output!=null?input+output:null),cached,cacheWrite,reasoning:number(u.output_tokens_details?.reasoning_tokens??u.completion_tokens_details?.reasoning_tokens),costUSD:number(u.cost)};
}
function aggregate(events){
 const sum={attempts:events.length,operations:new Set(events.map(e=>e.operation)).size,success:0,failed:0,rateLimited:0,timeouts:0,input:0,output:0,total:0,cached:0,cacheWrite:0,reasoning:0,costUSD:0,usageReported:0,costReported:0,costEstimated:0,estimatedCostUSD:0,unpriced:0,allowanceEstimated:0,duration:0};
 for(const e of events){if(e.ok)sum.success++;else sum.failed++;if(e.status===429)sum.rateLimited++;if(e.error==='timeout')sum.timeouts++;sum.duration+=e.duration||0;if(e.tokens?.costUSD==null&&e.estimate?.usd!=null){sum.costEstimated++;sum.estimatedCostUSD+=e.estimate.usd;if(e.estimate.billing==='subscription-allowance')sum.allowanceEstimated++;}else if(e.kind!=='catalog'&&e.tokens?.costUSD==null)sum.unpriced++;if(e.tokens?.reported)sum.usageReported++;if(e.tokens?.costUSD!=null)sum.costReported++;for(const k of ['input','output','total','cached','cacheWrite','reasoning','costUSD'])sum[k]+=e.tokens?.[k]||0;}
 const durations=events.map(e=>e.duration).filter(Number.isFinite).sort((a,b)=>a-b),q=p=>durations.length?durations[Math.min(durations.length-1,Math.floor((durations.length-1)*p))]:null;
 return {...sum,knownCostUSD:sum.costUSD+sum.estimatedCostUSD,retries:Math.max(0,sum.attempts-sum.operations),successRate:events.length?sum.success/events.length:null,meanMs:durations.length?sum.duration/durations.length:null,p50Ms:q(.5),p95Ms:q(.95),maxMs:durations.at(-1)??null,outputPerSecond:sum.duration?sum.output/(sum.duration/1000):null};
}
function create({file,now=Date.now,limit=10000,pricing}={}){
 let loaded=false,state,active=new Map(),timer=0,writing=Promise.resolve(),failure='',closed=false;const featureCache=new WeakMap();
 function info(event){let value=featureCache.get(event);if(!value){value=usageInfo.feature(event.feature,event.kind);featureCache.set(event,value);}return value;}
 function describe(event){const f=info(event);return {...event,feature:f.label,featureId:f.id,featureGroup:f.group,featureDescription:f.description};}
 const filename=()=>typeof file==='function'?file():file;
 function load(){if(loaded)return;loaded=true;state={version:1,since:now(),events:[],dropped:0};try{const saved=JSON.parse(fs.readFileSync(filename(),'utf8'));if(saved.version===1&&Array.isArray(saved.events))state={...state,since:number(saved.since)||state.since,events:saved.events.slice(-limit),dropped:number(saved.dropped)||0};}catch(e){if(e.code!=='ENOENT')failure='Saved AI statistics could not be read.';}}
 function snapshot(){load();return {version:1,since:state.since,events:state.events,dropped:state.dropped};}
 function persist(){clearTimeout(timer);timer=0;const data=JSON.stringify(snapshot());writing=writing.catch(()=>{}).then(async()=>{if(closed)return;const f=filename(),tmp=f+'.tmp';await fs.promises.mkdir(path.dirname(f),{recursive:true});await fs.promises.writeFile(tmp,data);if(closed){await fs.promises.unlink(tmp).catch(()=>{});return;}fs.renameSync(tmp,f);failure='';}).catch(error=>{failure='AI statistics could not be saved. In-memory data is still available.';throw error;});return writing;}
 function saveSoon(){clearTimeout(timer);timer=setTimeout(()=>persist().catch(()=>{}),250);timer.unref?.();}
 function origin(value){try{const u=new URL(value);return /^https?:$/.test(u.protocol)?u.origin:undefined;}catch(_){return undefined;}}
 function begin(meta={}){load();const id=crypto.randomUUID(),started=now();active.set(id,{id,operation:text(meta.operation)||id,provider:text(meta.provider)||'custom',endpoint:origin(meta.endpoint),model:text(meta.model)||'not specified',feature:text(meta.feature)||'AI request',protocol:text(meta.protocol)||'request',kind:meta.kind==='catalog'?'catalog':'generation',reasoning:text(meta.reasoning)||'default',budget:number(meta.budget),started});return id;}
 function finish(id,result={}){const e=active.get(id);if(!e)return;active.delete(id);const ended=now(),usage=tokens(result.json,e.protocol);
  // Only OpenRouter's cost field is known to be USD. Never invent prices
  // or interpret another provider's unlabelled billing units as dollars.
  const raw=result.json?.usage||result.json?.response?.usage||{};usage.costUSD=number(raw.cost_usd??raw.costUSD)??(e.provider==='openrouter'||String(raw.currency).toUpperCase()==='USD'?number(raw.cost):null);
  const error=result.error==='timeout'?'timeout':result.error==='interrupted'?'interrupted':result.ok?'':result.status?'http':'network';
  state.events.push({...e,ended,duration:Math.max(0,ended-e.started),ok:!!result.ok,status:number(result.status)||0,error,tokens:usage,requestId:text(result.requestId),rate:result.rate||null});
  if(state.events.length>limit){state.dropped+=state.events.length-limit;state.events.splice(0,state.events.length-limit);}refreshEstimates();saveSoon();
 }
 function refreshEstimates(){load();if(closed||!pricing)return;pricing.request(state.events);let changed=false;for(const e of state.events){if(e.tokens?.costUSD!=null||e.estimate)continue;const value=require('./ai-pricing').estimate(e,pricing.get(e));if(value){e.estimate=value;changed=true;}}if(changed)saveSoon();}
 function pricingStatus(){return pricing?.status()||{loading:false,error:'',lastChecked:0};}
 function matching({from=0,to=Infinity,provider='',model='',kind='',feature='',featureGroup='',status='',search=''}={}){const wanted=feature?usageInfo.feature(feature).id:'';return state.events.filter(e=>{const f=info(e);return e.started>=from&&e.started<=to&&(!provider||e.provider===provider)&&(!model||e.model===model)&&(!kind||e.kind===kind)&&(!feature||e.feature===feature||f.id===feature||f.id===wanted)&&(!featureGroup||f.group===featureGroup)&&(!status||(status==='success'?e.ok:!e.ok))&&(!search||[e.provider,e.model,e.feature,f.label,f.group,e.protocol].join(' ').toLowerCase().includes(String(search).toLowerCase()));});}
 function query(options={}){load();refreshEstimates();let {page=0,pageSize=50}=options;const events=matching(options);
  const groups=(key,get=e=>e[key])=>{const buckets=new Map();for(const e of events){const name=get(e);if(!buckets.has(name))buckets.set(name,[]);buckets.get(name).push(e);}return [...buckets].map(([name,rows])=>({name,...aggregate(rows)})).sort((a,b)=>b.attempts-a.attempts);};
  const days=new Map();for(const e of events){const day=new Date(e.started).toISOString().slice(0,10);if(!days.has(day))days.set(day,[]);days.get(day).push(e);}
  const featureBuckets=new Map();for(const e of events){const f=info(e);if(!featureBuckets.has(f.id))featureBuckets.set(f.id,[]);featureBuckets.get(f.id).push(e);}
  const features=[...featureBuckets.values()].map(rows=>{const f=info(rows[0]);return {id:f.id,name:f.label,group:f.group,description:f.description,...aggregate(rows)};}).sort((a,b)=>b.attempts-a.attempts||a.name.localeCompare(b.name));
  const available=[...new Map(state.events.map(e=>{const f=info(e);return [f.id,{id:f.id,name:f.label,group:f.group,description:f.description}];})).values()].sort((a,b)=>a.group.localeCompare(b.group)||a.name.localeCompare(b.name));
  const filters={features:available,providers:[...new Set(state.events.map(e=>e.provider))].sort().map(name=>({name})),models:[...new Set(state.events.map(e=>e.model))].sort().map(name=>({name}))};
  pageSize=Math.max(1,Math.min(200,Number(pageSize)||50));page=Math.max(0,Math.min(Math.ceil(events.length/pageSize)-1,Math.floor(Number(page)||0)));
  return {filters,pricing:{...pricingStatus(),sources:[...new Map(events.filter(e=>e.estimate).map(e=>[e.estimate.sourceURL,{source:e.estimate.source,sourceURL:e.estimate.sourceURL,checkedAt:e.estimate.checkedAt}])).values()]},since:state.since,oldest:state.events[0]?.started||null,dropped:state.dropped,retained:state.events.length,limit,saveError:failure,active:[...active.values()].map(describe),summary:aggregate(events),providers:groups('provider'),models:groups('model'),features,protocols:groups('protocol'),statuses:groups('status',e=>e.status?'HTTP '+e.status:e.error||'Unknown'),days:[...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,es])=>({day,...aggregate(es)})),page,pageSize,total:events.length,events:events.slice().reverse().slice(page*pageSize,(page+1)*pageSize).map(e=>({...describe(e),pricingReason:e.tokens?.costUSD==null&&!e.estimate?pricing?.reason(e):undefined}))};
 }
 function exportData(options={}){load();refreshEstimates();const events=matching(options);return {...snapshot(),events:events.map(describe),filters:Object.fromEntries(['from','to','provider','model','kind','feature','featureGroup','status','search'].filter(k=>options[k]!=null&&options[k]!=='').map(k=>[k,options[k]])),retained:state.events.length,pricing:pricingStatus(),active:[...active.values()].map(describe),summary:aggregate(events),exportedAt:now()};}
 async function clear(){load();const previous=state;state={version:1,since:now(),events:[],dropped:0};try{await persist();}catch(error){state={...previous,events:[...previous.events,...state.events].slice(-limit)};throw error;}}
 function shutdown(){clearTimeout(timer);for(const id of [...active.keys()])finish(id,{ok:false,error:'interrupted'});clearTimeout(timer);closed=true;const f=filename(),tmp=f+'.shutdown.tmp';try{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(tmp,JSON.stringify(snapshot()));fs.renameSync(tmp,f);}catch(_){}}
 return {begin,finish,query,exportData,clear,refreshEstimates,refreshPricing:()=>{load();pricing?.request(state.events,{force:true});return query();},flush:persist,shutdown};
}
module.exports={create,tokens,aggregate};
