'use strict';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
function parse(html){
  const match=String(html||'').match(/"playerStoryboardSpecRenderer"\s*:\s*\{\s*"spec"\s*:\s*("(?:[^"\\]|\\[\s\S])*")/);
  if(!match)return null;
  try{const spec=JSON.parse(match[1]);return spec.includes('|')&&spec.length<16000?spec:null;}catch(_){return null;}
}
function register({ipcMain,net}){
  const pending=new Map();
  ipcMain.handle('yt-storyboards',(_event,id)=>{
    if(!/^[A-Za-z0-9_-]{11}$/.test(String(id)))return {ok:false,error:'Invalid video ID'};
    if(pending.has(id))return pending.get(id);
    const job=(async()=>{
      try{
        const response=await net.fetch('https://www.youtube.com/watch?v='+id+'&hl=en',{headers:{'User-Agent':UA,'Accept-Language':'en-US,en;q=0.9'},signal:AbortSignal.timeout(15000)});
        if(!response.ok)return {ok:false,error:'YouTube preview request failed'};
        const sbSpec=parse(await response.text());return {ok:!!sbSpec,sbSpec};
      }catch(_){return {ok:false,error:'YouTube previews are temporarily unavailable'};}
      finally{pending.delete(id);}
    })();pending.set(id,job);return job;
  });
}
module.exports={parse,register};
