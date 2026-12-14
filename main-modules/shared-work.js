'use strict';
const {createHash}=require('node:crypto');
const {Worker}=require('node:worker_threads');
const path=require('node:path');
const {serialize}=require('node:v8');

// One bounded cache and worker for all UI windows. Never cache mutations,
// authenticated generic HTTP requests, playback URLs, or failures.
class SharedWork {
  constructor({limit=16,ttl=30000,maxBytes=32*1024*1024}={}){this.limit=limit;this.ttl=ttl;this.maxBytes=maxBytes;this.bytes=0;this.epoch=0;this.cache=new Map();this.pending=new Map();this.worker=null;this.jobs=new Map();this.seq=0;this.closed=false;this.counts={hits:0,joined:0,completed:0,failed:0};}
  read(namespace,payload,run,ttl=this.ttl){
    if(this.closed)return Promise.reject(Error('Background service closed'));
    const epoch=this.epoch,key=epoch+':'+namespace+':'+createHash('sha256').update(JSON.stringify(payload)).digest('hex'),now=Date.now(),hit=this.cache.get(key);
    if(hit&&now-hit.at<ttl){this.counts.hits++;this.cache.delete(key);this.cache.set(key,hit);return Promise.resolve(hit.value);}
    if(this.pending.has(key)){this.counts.joined++;return this.pending.get(key);}
    if(this.pending.size>=32)return Promise.reject(Error('Background service is busy. Retry shortly.'));
    const task=Promise.resolve().then(run).then(value=>{this.counts.completed++;if(!this.closed&&epoch===this.epoch&&value!=null&&value.ok!==false){const bytes=serialize(value).byteLength,prior=this.cache.get(key);if(prior){this.bytes-=prior.bytes;this.cache.delete(key);}if(bytes<=this.maxBytes){this.cache.set(key,{at:Date.now(),value,bytes});this.bytes+=bytes;}while(this.cache.size>this.limit||this.bytes>this.maxBytes){const oldest=this.cache.keys().next().value;this.bytes-=this.cache.get(oldest).bytes;this.cache.delete(oldest);}}return value;},error=>{this.counts.failed++;throw error;}).finally(()=>this.pending.delete(key));
    this.pending.set(key,task);return task;
  }
  history(payload){return this.read('history',payload,()=>this.compute(payload),30000);}
  compute(payload){
    if(!this.worker){
      const worker=this.worker=new Worker(path.join(__dirname,'history-worker.js'));worker.unref();
      const fail=error=>{if(this.worker!==worker)return;this.worker=null;for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(error);}this.jobs.clear();worker.terminate().catch(()=>{});};
      worker.on('message',message=>{const job=this.jobs.get(message.id);if(!job)return;clearTimeout(job.timer);this.jobs.delete(message.id);if(message.index)this.index=message.index;if(message.error)job.reject(Error(message.error));else job.resolve(message.model);if(!this.jobs.size)worker.unref();});
      worker.on('error',fail);worker.on('exit',code=>{if(this.worker===worker)fail(Error('History worker stopped ('+code+')'));});
    }
    const id=++this.seq;this.worker.ref();
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(!this.jobs.has(id))return;const worker=this.worker;this.worker=null;for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(Error('History processing timed out. Retry to continue.'));}this.jobs.clear();worker?.terminate().catch(()=>{});},30000);timer.unref?.();this.jobs.set(id,{resolve,reject,timer});try{this.worker.postMessage({id,payload});}catch(error){clearTimeout(timer);this.jobs.delete(id);reject(error);}});
  }
  clear(){this.epoch++;this.cache.clear();this.bytes=0;}
  stats(){return {...this.counts,cached:this.cache.size,cacheBytes:this.bytes,pending:this.pending.size,workerJobs:this.jobs.size,workerActive:!!this.worker,index:this.index||null};}
  close(){this.closed=true;this.clear();for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(Error('Background service closed'));}this.jobs.clear();const worker=this.worker;this.worker=null;worker?.terminate().catch(()=>{});}
}
function register(ipcMain,{app,isUIURL}){
  const service=new SharedWork();
  ipcMain.handle('shared-history',async(event,payload)=>{if(!isUIURL(event.senderFrame?.url||event.sender.getURL()))return {ok:false,error:'UI only'};try{return {ok:true,model:await service.history(payload)};}catch(error){return {ok:false,error:String(error.message||error)};}});
  ipcMain.handle('shared-work-status',event=>isUIURL(event.senderFrame?.url||event.sender.getURL())?service.stats():null);
  app.once('will-quit',()=>service.close());return service;
}
module.exports={SharedWork,register};
