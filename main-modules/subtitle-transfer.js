'use strict';
const MAX_BYTES=4*1024*1024;
const retryStatus=new Set([408,429,500,502,503,504]);
async function transfer(url,{fetch=global.fetch,chromiumFetch,userAgent='Deck v1.2',delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const parsed=new URL(url);
  if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('The subtitle provider returned an invalid download link.');
  let last;
  for(let attempt=0;attempt<3;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
    try{
      const request=attempt&&chromiumFetch?chromiumFetch:fetch;
      const response=await request(parsed.href,{headers:{'User-Agent':userAgent},signal:controller.signal});
      if(!response.ok){await response.body?.cancel?.();const error=Error([401,403,404,410].includes(response.status)?'The subtitle download link expired or was rejected. Click Use to request a fresh link.':'Subtitle server returned HTTP '+response.status);error.retry=retryStatus.has(response.status);throw error;}
      const chunks=[];let bytes=0;
      if(response.body?.getReader){const reader=response.body.getReader();try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>MAX_BYTES){await reader.cancel();const error=Error('Subtitle file is larger than 4 MB.');error.retry=false;throw error;}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}}
      else {const buffer=Buffer.from(await response.arrayBuffer());bytes=buffer.length;chunks.push(buffer);}
      if(bytes>MAX_BYTES){const error=Error('Subtitle file is larger than 4 MB.');error.retry=false;throw error;}
      const buffer=Buffer.concat(chunks),utf8=buffer.toString('utf8');
      return (buffer[0]===0xff&&buffer[1]===0xfe?buffer.toString('utf16le'):utf8.includes('\ufffd')?new TextDecoder('windows-1252').decode(buffer):utf8).replace(/^\uFEFF/,'');
    }catch(error){last=error;if(error.retry===false)throw error;if(error.retry==null&&error.name!=='TypeError'&&error.name!=='AbortError'&&!error.cause?.code)throw error;}
    finally{clearTimeout(timer);}
    if(attempt<2)await delay(250*(attempt+1));
  }
  if(last.retry)throw last;
  throw Error('Subtitle transfer failed ('+String(last.cause?.code||last.code||last.name||'network')+'). Check the connection and click Use to retry.');
}
module.exports={transfer,MAX_BYTES};
