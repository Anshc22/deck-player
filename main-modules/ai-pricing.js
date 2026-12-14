'use strict';
const fs=require('node:fs'),path=require('node:path'),{Worker}=require('node:worker_threads');
const DAY=86400000,valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const aliases={'opencode-free':'opencode',gemini:'google',moonshot:'moonshotai',qwen:'alibaba',together:'togetherai',fireworks:'fireworks-ai',novita:'novita-ai'};
const hosts={openai:['api.openai.com'],anthropic:['api.anthropic.com'],google:['generativelanguage.googleapis.com'],openrouter:['openrouter.ai'],'opencode-go':['opencode.ai'],opencode:['opencode.ai'],deepseek:['api.deepseek.com'],groq:['api.groq.com'],moonshotai:['api.moonshot.ai','api.moonshot.cn'],zai:['api.z.ai'],alibaba:['dashscope-intl.aliyuncs.com','dashscope.aliyuncs.com'],togetherai:['api.together.xyz','api.together.ai'],'fireworks-ai':['api.fireworks.ai'],vercel:['ai-gateway.vercel.sh']};
function provider(event){
 const id=aliases[event.provider]||String(event.provider||'');
 if(!id||['custom','local','ollama','lmstudio','azure','bedrock','vertex'].includes(id)||id.includes('.')||id.includes('/'))return null;
 if(event.endpoint&&hosts[id]){try{if(!hosts[id].includes(new URL(event.endpoint).hostname))return null;}catch(_){return null;}}
 return id;
}
function key(event){const p=provider(event);return p?JSON.stringify([p,String(event.model||'')]):null;}
function rates(cost){
 if(!cost||!valid(cost.input)||!valid(cost.output))return null;
 return {input:cost.input,output:cost.output,cacheRead:valid(cost.cache_read)?cost.cache_read:null,cacheWrite:valid(cost.cache_write)?cost.cache_write:null};
}
function normalizeCost(cost){
 const base=rates(cost);if(!base)return null;
 let tiers=(Array.isArray(cost.tiers)?cost.tiers:[]).filter(t=>t?.tier?.type==='context'&&valid(t.tier.size)&&rates(t)).map(t=>({above:t.tier.size,...rates(t)}));
 if(!tiers.length&&rates(cost.context_over_200k))tiers=[{above:200000,...rates(cost.context_over_200k)}];
 return {rates:base,tiers:tiers.sort((a,b)=>a.above-b.above)};
}
function estimate(event,quote){
 const t=event.tokens;if(event.kind==='catalog'||t?.costUSD!=null||!valid(t?.input)||!valid(t?.output)||!quote)return null;
 if(quote.provider!==provider(event)||quote.model!==event.model)return null;
 if(event.endpoint){try{if(!(quote.hosts||hosts[quote.provider]||[]).includes(new URL(event.endpoint).hostname))return null;}catch(_){return null;}}
 const cached=t.cached??0,write=t.cacheWrite??0;if(!valid(cached)||!valid(write)||cached+write>t.input)return null;
 let r=quote.rates;for(const tier of quote.tiers||[])if(t.input>tier.above)r=tier;
 if(!r||!valid(r.input)||!valid(r.output)||(cached>0&&!valid(r.cacheRead))||(write>0&&!valid(r.cacheWrite)))return null;
 const amount=((t.input-cached-write)*r.input+t.output*r.output+cached*(r.cacheRead||0)+write*(r.cacheWrite||0))/1e6;
 if(!valid(amount))return null;
 return {usd:amount,basis:'web-price-estimate',billing:quote.provider==='opencode-go'?'subscription-allowance':'list-price',source:quote.source,sourceURL:quote.sourceURL,providerURL:quote.providerURL||null,checkedAt:quote.checkedAt,pricingModel:quote.model,rates:{...r},unit:'USD per 1M tokens',assumptions:[...(!event.endpoint?['Provider matched from the saved provider label; the older record has no endpoint.']:[]),...(t.cached==null?['Cache reads were not reported; input is priced as uncached.']:[]),...(t.cacheWrite==null?['Cache writes were not reported.']:[]),'Token-only estimate using the checked rates; historical rates, discounts, taxes and non-token fees may differ.']};
}
function parseGoPrices(html){const cheerio=require('cheerio'),clean=s=>String(s||'').replace(/\([^)]*\)/g,'').replace(/[^a-z0-9]/gi,'').toLowerCase();const $=cheerio.load(html),prices={},names={};const price=cell=>{const c=$(cell).clone();c.find('del,s').remove();const t=c.text().trim();if(/^free$/i.test(t))return 0;return /^\$\s*[\d.]+$/.test(t)?Number(t.replace(/[^\d.]/g,'')):null;};
 $('table').each((_i,table)=>{const headers=$(table).find('tr').first().find('th,td').map((_i,c)=>$(c).text().trim().toLowerCase()).get();
  $(table).find('tbody tr').each((_j,row)=>{const cells=$(row).find('td').get();if(cells.length<3)return;const name=$(cells[0]).text().trim();
   if(headers.includes('model id'))names[$(cells[1]).text().trim()]=clean(name);
   if(!headers.includes('input')||!headers.includes('output'))return;const rates={input:price(cells[headers.indexOf('input')]),output:price(cells[headers.indexOf('output')]),cacheRead:price(cells[headers.indexOf('cached read')]),cacheWrite:price(cells[headers.indexOf('cached write')])};
   if(rates.input==null||rates.output==null)return;const key=clean(name),match=name.match(/>\s*([\d.]+)\s*([KM])?/i),above=match?Number(match[1])*(match[2]?.toUpperCase()==='M'?1e6:match[2]?1000:1):0;const item=prices[key]||(prices[key]={tiers:[]});if(above){if(!item.tiers.some(t=>t.above===above))item.tiers.push({above,...rates});}else item.rates=rates;
  });
 });return {prices,names,at:Date.now()};}

function lookupBatch(requests,{file,force=false}={}){
 let worker,timer;const promise=new Promise((resolve,reject)=>{
  worker=new Worker(path.join(__dirname,'ai-pricing-worker.js'),{workerData:{requests,file,force}});
  timer=setTimeout(()=>{worker.terminate();reject(Error('Web pricing lookup timed out.'));},30000);timer.unref?.();
  worker.once('message',message=>{clearTimeout(timer);message.error&&!message.quotes?reject(Error(message.error)):resolve(message);});
  worker.once('error',error=>{clearTimeout(timer);reject(error);});worker.once('exit',code=>{if(code){clearTimeout(timer);reject(Error('Web pricing lookup stopped.'));}});
 });promise.cancel=()=>{clearTimeout(timer);worker?.terminate();};return promise;
}
function create({file,now=Date.now,onUpdate=()=>{},resolveBatch}={}){
 const filename=()=>typeof file==='function'?file():file;let loaded=false,entries={},pending=new Map(),activeKeys=new Set(),timer=null,inflight=null,closed=false,error='',lastChecked=0,forceNext=false,writing=Promise.resolve();
 function load(){if(loaded)return;loaded=true;try{const saved=JSON.parse(fs.readFileSync(filename(),'utf8'));if(saved.version===1&&saved.entries&&typeof saved.entries==='object'){entries=saved.entries;lastChecked=saved.lastChecked||0;}}catch(_){} }
 function get(event){load();const q=entries[key(event)]?.quote;if(event.endpoint){try{if(!(q?.hosts||hosts[q?.provider]||[]).includes(new URL(event.endpoint).hostname))return null;}catch(_){return null;}}return q&&valid(q.checkedAt)&&q.checkedAt<=now()+300000&&now()-q.checkedAt<=7*DAY?q:null;}
 function reason(event){load();if(!key(event))return 'No unambiguous public provider pricing match for this endpoint.';return entries[key(event)]?.reason||'Published pricing or the required token breakdown is not available.';}
 function persist(){const data=JSON.stringify({version:1,entries,lastChecked});writing=writing.catch(()=>{}).then(async()=>{if(closed)return;const f=filename(),tmp=f+'.tmp';await fs.promises.mkdir(path.dirname(f),{recursive:true});await fs.promises.writeFile(tmp,data);if(!closed)fs.renameSync(tmp,f);});writing.catch(()=>{});}
 async function run(){timer=null;if(closed||inflight||!pending.size)return;const requests=[...pending.values()];pending.clear();activeKeys=new Set(requests.map(key));error='';const force=forceNext;forceNext=false;
  try{const task=(resolveBatch||module.exports.lookupBatch)(requests,{file:filename()+'.catalog',force});inflight=task;const result=await task;if(closed)return;lastChecked=now();error=result.warning||'';
   const found=new Map((result.quotes||[]).map(q=>[JSON.stringify([q.provider,q.model]),q]));
   for(const request of requests){const k=key(request),q=found.get(k);const okay=q&&q.rates&&valid(q.rates.input)&&valid(q.rates.output)&&/^https:\/\//.test(q.sourceURL||'')&&valid(q.checkedAt);entries[k]={at:now(),quote:okay?q:result.warning?entries[k]?.quote||null:null,reason:okay?'':'No published rate matched this exact provider/model.'};}
   persist();onUpdate();
  }catch(e){if(!closed){error=String(e.message||e).slice(0,180);for(const request of requests)entries[key(request)]={...entries[key(request)],at:now(),reason:'Web pricing unavailable. Use Refresh web prices to retry.'};onUpdate();}}
  finally{inflight=null;activeKeys.clear();if(!closed&&pending.size)timer=setTimeout(run,100);}
 }
 function request(events,{force=false}={}){load();if(closed)return;for(const event of events){if(event.kind==='catalog'||event.tokens?.costUSD!=null||!valid(event.tokens?.input)||!valid(event.tokens?.output)||event.estimate&&!force)continue;const k=key(event);if(!k||activeKeys.has(k))continue;const old=entries[k],ttl=old?.quote?DAY:600000;if(!force&&old&&now()-old.at<ttl)continue;pending.set(k,{provider:provider(event),model:event.model,endpoint:event.endpoint});}if(pending.size)forceNext||=force;if(pending.size&&!timer&&!inflight)timer=setTimeout(run,100);}
 function status(){return {loading:!!(timer||inflight||pending.size),error,lastChecked};}
 function close(){closed=true;clearTimeout(timer);pending.clear();inflight?.cancel?.();}
 return {get,reason,request,status,close,flush:()=>writing};
}
module.exports={provider,key,rates,normalizeCost,estimate,lookupBatch,create,hosts,parseGoPrices};
