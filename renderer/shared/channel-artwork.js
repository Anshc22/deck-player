(function(root) {
  'use strict';
  function identity(item) {
    const platform=String(item?.platform||'').toLowerCase(),id=String(item?.id||'').trim();
    if(!['youtube','twitch','kick','linkers'].includes(platform)||!(/^[\w-]{1,100}$/).test(id))return null;
    const channel=platform==='youtube'?id:id.toLowerCase();
    const url=platform==='youtube'
      ?'https://www.youtube.com/watch?v='+encodeURIComponent(channel)
      :platform==='linkers'
        ?'https://linkers.ooo/streaming/embed/player/'+encodeURIComponent(channel)+'?autoplay=1'
        :'https://'+(platform==='twitch'?'www.twitch.tv':'kick.com')+'/'+encodeURIComponent(channel);
    return {platform,id:channel,key:platform+':'+channel,url};
  }
  function image(value) {
    const url=String(value||'').trim().replace(/^\/\//,'https://').replace(/%7B/ig,'{').replace(/%7D/ig,'}').replace(/%?\{width\}/g,'320').replace(/%?\{height\}/g,'180');
    return /^(?:https?:\/\/|data:image\/(?:png|jpe?g|webp|gif|avif|svg\+xml);base64,)/i.test(url)?url:'';
  }
  function create(api) {
    const cache=new Map(),pending=new Map();
    const label=(value,id)=>{const text=typeof value==='string'?value.trim():'';return !text||/^https?:\/\/|^UC[\w-]{22}$/i.test(text)||text===id?'':text;};
    function snapshot(item) {
      const id=identity(item);if(!id)return null;
      const info=api.getInfo?.(id.url)||{},preview=api.getPreview?.(id.url)||{},saved=cache.get(id.key)?.value||{};
      const channelName=label(item.channelName||item.name||item.channel,id.platform==='youtube'?id.id:'')||label(info.channel)||label(preview.name)||saved.channelName||(id.platform==='youtube'?'YouTube channel':id.id);
      const mediaType=id.platform==='youtube'
        ?(info.live===true?'LIVE':info.live===false||info.pastLive===1?'VOD':saved.mediaType||'Unknown')
        :id.platform==='linkers'
          ?(item.live===true?'LIVE':item.live===false?'Offline':saved.mediaType||'Unknown')
          :(preview.ok?(preview.live?'LIVE':'Offline'):saved.mediaType||'Unknown');
      return {...id,channelName,mediaType,title:label(item.title)||label(info.title)||label(preview.live?.title)||saved.title||'',
        channelId:info.channelId||saved.channelId||'',
        viewers:mediaType==='LIVE'?[item.viewers,preview.live?.viewers,info.viewers,saved.viewers].find(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0)??null:null,
        avatar:image(item.avatar||item.profileImage)||image(api.getAvatar?.(id.url))||image(preview.avatar)||saved.avatar||'',
        thumb:image(item.thumb||item.thumbnail)||image(info.thumb)||image(preview.live?.thumb)||saved.thumb||image(id.platform==='youtube'?api.getVideoThumb?.(id.url):api.getLiveThumb?.(id.url))};
    }
    async function resolve(item,force=false) {
      const id=identity(item);if(!id)return null;
      const old=cache.get(id.key);
      if(!force&&old&&Date.now()-old.at<old.ttl)return snapshot(item);
      if(pending.has(id.key))return pending.get(id.key);
      const request=(async()=>{
        let result=snapshot(item),preview=null;
        if(id.platform==='youtube') {
          if(force||!old||Date.now()-old.at>=old.ttl||!result.channelId||result.channelName==='YouTube channel'||!result.title||!result.thumb||result.mediaType==='Unknown') {
            try{await api.fetchInfo?.(id.url);}catch(_){}
            result=snapshot(item);
          }
        } else if(id.platform==='linkers') {
          result=snapshot(item);
        } else {
          try{preview=await api.fetchPreview?.(id.url,force);}catch(_){}
          if(preview?.ok) {
            result={...result,mediaType:preview.live?'LIVE':'Offline',viewers:preview.live&&typeof preview.live.viewers==='number'?preview.live.viewers:null,channelName:label(preview.name)||result.channelName,title:label(preview.live?.title)||result.title,
              avatar:image(preview.avatar)||result.avatar,thumb:image(preview.live?.thumb)||result.thumb};
          }
        }
        if(!result.avatar&&id.platform!=='linkers') {
          const channelUrl=result.channelId?'https://www.youtube.com/channel/'+encodeURIComponent(result.channelId):id.url;
          try{result.avatar=image(await api.fetchAvatar?.(channelUrl))||'';}catch(_){}
        }
        if(result.avatar) {try{api.saveAvatar?.(id.url,result.avatar);}catch(_){} }
        if(result.title||result.thumb) {try{api.saveInfo?.(id.url,{title:result.title||null,channel:result.channelName,thumb:result.thumb||null});}catch(_){} }
        const complete=!!result.avatar&&!!result.thumb&&(id.platform!=='youtube'||result.channelName!=='YouTube channel');
        cache.set(id.key,{at:Date.now(),ttl:complete?45000:25000,value:result});
        if(cache.size>100)cache.delete(cache.keys().next().value);
        return result;
      })();
      pending.set(id.key,request);
      try{return await request;}finally{pending.delete(id.key);}
    }
    return {snapshot,resolve};
  }
  const api={identity,image,create};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckChannelArtwork=api;
})(typeof window==='object'?window:globalThis);
