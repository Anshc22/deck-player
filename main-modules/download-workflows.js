'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const validHash=hash=>/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(hash||'');
function priorities(files,plan=[],claims=[]){const order=new Map(plan.map((index,k)=>[Number(index),k])),active=new Set(claims.map(Number));return files.map((file,k)=>{const index=file.index??k,original=Number(file.priority);return {index,original,priority:original===0?0:active.has(index)?7:order.has(index)?order.get(index)===0?7:order.get(index)<3?6:1:original};});}
function seekReadiness(ranges,fraction,{progress=0,container=''}={}){if(!Number.isFinite(fraction)||fraction<0||fraction>1)return {state:'unknown',reason:'Invalid seek position'};if(progress>=1)return {state:'ready',reason:'File is fully downloaded'};const hit=(ranges||[]).some(([start,end])=>fraction>=start&&fraction<end);return {state:hit?'estimated-ready':'waiting',reason:hit?'Bytes near this position are downloaded. Time-to-byte mapping is approximate for '+(container||'this container')+'; codec headers/keyframes may still be needed.':'More data is required near this estimated position. Seeking does not silently change file priorities.'};}
function candidates(files){const groups=new Map();for(const file of files){if(!file||file.complete===false||!file.name||!Number.isSafeInteger(file.size)||file.size<=0)continue;const key=String(file.size);if(!groups.has(key))groups.set(key,[]);const group=groups.get(key);if(!group.some(x=>x.client===file.client&&x.key===file.key))group.push(file);}return [...groups.values()].filter(group=>group.length>1).map(files=>({confidence:'possible',reason:'Same exact byte size, including potentially renamed copies; verify content before treating these as identical.',files}));}
async function digest(file){const hash=crypto.createHash('sha256');for await(const bytes of fs.createReadStream(file))hash.update(bytes);return hash.digest('hex');}
function create({client,read=()=>({}),save=()=>{},scope=()=>'',getClient=()=>client}){
  let serial=Promise.resolve();const claims=new Map(),applied=new Map();
  const run=fn=>{const task=serial.then(fn);serial=task.catch(()=>{});return task;};
  const capture=()=>({scope:scope(),client:getClient()});
  const state=context=>read(context.scope)||{};
  const check=(context,active)=>{if(active&&scope()!==context.scope)throw Error('Download client changed. Retry against the current connection.');};
  const journal=(context,hash,rows)=>{const current=state(context);return save({...current,baselines:{...current.baselines,[hash]:Object.fromEntries(rows)}},context.scope);};
  const records=value=>new Map(Object.entries(value||{}).map(([key,row])=>[Number(key),row]));
  async function reconcile(hash,context,requiredIndex=null,active=false){
    check(context,active);const files=await context.client.qbit('torrents/files',{hash});check(context,active);
    if(requiredIndex!==null&&!files.some((file,k)=>(file.index??k)===requiredIndex&&Number(file.priority)!==0))throw Error('The streamed file is missing or excluded. Select it for downloading first.');
    const current=state(context),plan=current.plans?.[hash]||[],ids=[...claims.values()].filter(c=>c.hash===hash&&c.context.scope===context.scope).map(c=>c.index);
    const wanted=priorities(files,plan,ids),key=context.scope+'|'+hash,previous=applied.get(key)||records(current.baselines?.[hash]),next=new Map(previous),attempts=[];
    try{
      for(const entry of wanted){
        check(context,active);
        const record=previous.get(entry.index),old=record&&entry.original!==record.applied?{...record,original:entry.original}:record,controlled=ids.includes(entry.index)||plan.includes(entry.index);
        let value=controlled?entry.priority:old&&entry.original===old.applied?old.original:entry.original;
        if(entry.original===0)value=0;
        if(old&&entry.original!==old.applied){next.delete(entry.index);if(!controlled||entry.original===0)continue;}
        if(value!==entry.original){
          const before=new Map(next);before.set(entry.index,{original:old?.original??entry.original,applied:controlled?value:(old?.applied??value)});
          await journal(context,hash,before);check(context,active);
          // The server may apply a write even when its acknowledgement is lost.
          attempts.push(entry);
          await context.client.qbit('torrents/filePrio',{hash,id:String(entry.index),priority:String(value)},true);check(context,active);
        }
        if(controlled&&entry.original!==0)next.set(entry.index,{original:old?.original??entry.original,applied:value});else next.delete(entry.index);
      }
      check(context,active);await journal(context,hash,next);check(context,active);applied.set(key,next);
      return {files:wanted,active:ids,plan};
    }catch(error){
      const recovery=records(state(context).baselines?.[hash]);
      for(const entry of attempts.reverse())try{
        await context.client.qbit('torrents/filePrio',{hash,id:String(entry.index),priority:String(entry.original)},true);
        previous.has(entry.index)?recovery.set(entry.index,previous.get(entry.index)):recovery.delete(entry.index);
      }catch(_){} // Preserve the journal for every unacknowledged rollback.
      applied.delete(key);try{await journal(context,hash,recovery);}catch(_){}
      throw error;
    }
  }
  return {
    context:capture,state:()=>read(scope()),
    preview:async hash=>{
      if(!validHash(hash))throw Error('Invalid torrent');const context=capture();check(context,true);
      const files=await context.client.qbit('torrents/files',{hash});check(context,true);
      return priorities(files,state(context).plans?.[hash]||[],[...claims.values()].filter(c=>c.hash===hash&&c.context.scope===context.scope).map(c=>c.index));
    },
    plan:(hash,indices)=>{const context=capture();return run(async()=>{
      if(!validHash(hash)||!Array.isArray(indices)||indices.length>10000||indices.some(n=>!Number.isSafeInteger(n)||n<0)||new Set(indices).size!==indices.length)throw Error('Choose a valid ordered file plan');
      check(context,true);const files=await context.client.qbit('torrents/files',{hash});check(context,true);
      if(indices.some(id=>!files.some((f,k)=>(f.index??k)===id&&Number(f.priority)!==0)))throw Error('A planned file is missing or excluded. Select it for downloading first.');
      const old=state(context);
      try{await save({...old,plans:{...old.plans,[hash]:indices}},context.scope);check(context,true);return await reconcile(hash,context,null,true);}
      catch(error){try{await save({...state(context),plans:old.plans||{}},context.scope);}catch(_){}throw error;}
    });},
    claim:(owner,hash,index,supplied)=>{const context=supplied||capture();return run(async()=>{
      if(!validHash(hash)||!Number.isSafeInteger(index)||index<0)throw Error('Invalid stream claim');check(context,!supplied);
      const previous=claims.get(owner);claims.set(owner,{hash,index,context});
      try{const result=await reconcile(hash,context,index,!supplied);if(previous&&(previous.hash!==hash||previous.context.scope!==context.scope))await reconcile(previous.hash,previous.context);return result;}
      catch(error){previous?claims.set(owner,previous):claims.delete(owner);try{await reconcile(hash,context);}catch(_){}throw error;}
    });},
    release:owner=>run(async()=>{const claim=claims.get(owner);if(!claim)return;claims.delete(owner);try{return await reconcile(claim.hash,claim.context);}catch(error){if(error?.status===404||/removed|not found/i.test(String(error?.message||'')))return;claims.set(owner,claim);throw error;}}),
    reconcile:hash=>{const context=capture();return run(()=>reconcile(hash,context,null,true));}
  };
}
module.exports={priorities,seekReadiness,candidates,digest,create};
