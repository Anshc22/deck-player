'use strict';
// Kick's v2 channel response can still point at the retired stream CDN.
// The v1 response advertises the current image CDN for the same broadcast.
function image(value){
 const raw=typeof value==='string'?value:value?.url||value?.src||'';
 try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch(_){return '';}
}
function create({fetchImpl=(...args)=>fetch(...args),now=Date.now}={}){
 const cache=new Map(),pending=new Map();
 async function modernize(slug,channel){
  const ls=channel?.livestream,thumb=image(ls?.thumbnail),name=String(slug||'').toLowerCase();
  if(!ls||!ls.id||!/^[a-z0-9_-]{1,80}$/.test(name)||thumb&&!/^https:\/\/stream\.kick\.com\/thumbnails\//i.test(thumb))return channel;
  const key=name+':'+ls.id;let hit=cache.get(key);
  if(!hit||now()-hit.at>=hit.ttl){
   let job=pending.get(key);
   if(!job){
    job=(async()=>{
     let artwork=null;
     try{
      const r=await fetchImpl('https://kick.com/api/v1/channels/'+encodeURIComponent(name),{headers:{Accept:'application/json','User-Agent':'DeckPlayer/1.0'},signal:AbortSignal.timeout(6000)});
      const data=r.ok?await r.json():null,live=data?.livestream,url=image(live?.thumbnail);
      if(String(live?.id)===String(ls.id)&&url&&!/^https:\/\/stream\.kick\.com\/thumbnails\//i.test(url))artwork={...(typeof live.thumbnail==='object'?live.thumbnail:{}),url,src:url};
     }catch(_){/* Keep available metadata when artwork is temporarily unavailable. */}
     const entry={at:now(),ttl:artwork?60000:15000,artwork};cache.set(key,entry);
     if(cache.size>100)cache.delete(cache.keys().next().value);return entry;
    })();pending.set(key,job);
   }
   try{hit=await job;}finally{if(pending.get(key)===job)pending.delete(key);}
  }
  return hit.artwork?{...channel,livestream:{...ls,thumbnail:{...(typeof ls.thumbnail==='object'?ls.thumbnail:{}),...hit.artwork}}}:channel;
 }
 return {modernize};
}
const live=create();
module.exports={create,image,modernize:live.modernize};
