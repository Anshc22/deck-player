(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else{root.DeckVideoSampling=api.create(root);root.addEventListener('pagehide',()=>root.DeckVideoSampling.dispose());root.addEventListener('pageshow',event=>{if(event.persisted)root.DeckVideoSampling=api.create(root);});}})(globalThis,function(){
 'use strict';
 function create(env){
  const pending=new Map();let worker=null,serial=0,closed=false,retryAt=0;
  const supported=()=>!!(env.Worker&&env.VideoFrame&&env.OffscreenCanvas);
  const error=(message,name='AbortError')=>Object.assign(new Error(message),{name});
  function reset(reason){
   if(worker){worker.onmessage=null;worker.onerror=null;worker.terminate();worker=null;}
   for(const task of pending.values()){env.clearTimeout(task.timer);task.reject(reason);}pending.clear();retryAt=Date.now()+5000;
  }
  function getWorker(){
   if(!worker){
    worker=new env.Worker(new URL('shared/video-sampling-worker.js',env.document.baseURI));
    worker.onmessage=({data})=>{const task=pending.get(data.id);if(!task)return;pending.delete(data.id);env.clearTimeout(task.timer);if(data.error)task.reject(error(data.error.message,data.error.name));else task.resolve(data.result);};
    worker.onerror=event=>{event.preventDefault?.();reset(error('Video sampling worker failed'));};
   }return worker;
  }
  async function sample(video,{mode='crop',width=160,height=Math.max(40,Math.round(width*video.videoHeight/video.videoWidth))}={}){
   if(closed||Date.now()<retryAt)throw error('Video sampler unavailable');
   if(!supported())throw error('Video sampling is unsupported','NotSupportedError');
   if(pending.size>=8)throw error('Video sampling queue is full','QuotaExceededError');
   if(!['crop','jpeg'].includes(mode)||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>512||height>512)throw error('Invalid sample options','RangeError');
   const target=getWorker(),frame=new env.VideoFrame(video),id=++serial;
   return new Promise((resolve,reject)=>{
    const timer=env.setTimeout(()=>reset(error('Video sampling timed out')),4000);pending.set(id,{resolve,reject,timer});
    try{target.postMessage({id,frame,width,height,mode},[frame]);}
    catch(e){pending.delete(id);env.clearTimeout(timer);reject(e);}
    finally{frame.close();}
   });
  }
  return {supported,sample,dispose(){closed=true;reset(error('Video sampler disposed'));},pending:()=>pending.size};
 }
 return {create};
});
