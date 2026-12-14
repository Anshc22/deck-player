(function(root) {
  'use strict';
  function identity(item) {
    if (!item) return null;
    let url;
    try { url=new URL(item.url); } catch (_) { return null; }
    const host=url.hostname.toLowerCase().replace(/^www\./,''),path=url.pathname.split('/').filter(Boolean);
    if(host==='twitch.tv'||host==='kick.com') {
      const platform=host==='twitch.tv'?'twitch':'kick';
      const channel=String(item.login||(['videos','clips'].includes(path[0])?item.channelId:path[0])||'').toLowerCase();
      return /^[\w-]+$/.test(channel)?{platform,channel,key:platform+':'+channel}:null;
    }
    if(host==='youtube.com'||host==='youtu.be') {
      let channel=item.channelId||item.chId||(path[0]==='channel'?path[1]:'');
      if(!channel) { const video=url.searchParams.get('v')||(host==='youtu.be'?path[0]:'');if(video)channel='video:'+video; }
      return channel?{platform:'youtube',channel:String(channel),key:'youtube:'+channel}:null;
    }
    return null;
  }
  function create(deck,notify=()=>{},options={}) {
    const entries=new Map(),bulk=new Map();let queue=[],running=0,epoch=0,disposed=false,oauth=null;
    const partitionFor=platform=>options.partitionFor?.(platform)||null;
    const entryKey=id=>id.key+'|'+(partitionFor(id.platform)||'main');
    const account=()=>oauth||(oauth=Promise.resolve().then(()=>deck.getOAuthStatus?.()).catch(()=>null));
    function imported(platform) {
      if(!bulk.has(platform))bulk.set(platform,(async()=>{
        const status=await account();
        const method=platform==='twitch'?'importTwitchFollows':'importYouTubeSubs';
        if(!status?.[platform]||!deck[method])return null;
        const reply=await deck[method]({all:true});
        if(!reply?.ok)return null;
        const keys=new Set((reply.follows||reply.channels||[]).map(identity).filter(Boolean).map(x=>x.key));
        return {keys,complete:reply.complete!==false};
      })().catch(()=>null));
      return bulk.get(platform);
    }
    async function read(id) {
      let data=null;
      if(id.platform!=='kick') {
        data=await imported(id.platform);
        if(data&&id.platform==='youtube'&&id.channel.startsWith('video:')) {
          try {
            const video=id.channel.slice(6);
            const info=options.resolveChannel?await options.resolveChannel(video):await deck.ytInfo?.(video);
            const channel=typeof info==='string'?info:info?.channelId;
            if(/^UC[\w-]{22}$/.test(channel||''))id={...id,channel,key:'youtube:'+channel};
          } catch (_) {}
        }
        if(data?.keys.has(id.key))return {state:'yes'};
      }
      // OAuth and the signed-in player can belong to different accounts.
      // A negative OAuth list must not hide the browser account's follows.
      const reply=await deck.webFollow?.({platform:id.platform,channel:id.channel,partition:id.partition,action:'status',fast:true});
      if(reply?.ok&&typeof reply.following==='boolean')return {state:reply.following||reply.subscribed===true?'yes':'no'};
      if(data?.complete&&!id.channel.startsWith('video:')&&(!reply||reply.needLogin))return {state:'no'};
      return {state:reply?.needLogin?'login':'unknown'};
    }
    function pump() {
      while(!disposed&&running<4&&queue.length) {
        const job=queue.shift();running++;
        Promise.resolve().then(()=>read(job.id)).catch(()=>({state:'unknown'})).then(result=>{
          if(!disposed&&job.epoch===epoch){entries.set(job.key,{...result,platform:job.id.platform});notify();}
        }).finally(()=>{running--;pump();});
      }
    }
    return {
      ensure(items) {
        for(const item of items||[]) {
          const id=identity(item);if(!id)continue;const key=entryKey(id);if(entries.has(key))continue;
          entries.set(key,{state:'pending',platform:id.platform});queue.push({id:{...id,partition:partitionFor(id.platform)},key,epoch});
        }
        pump();
      },
      allows(item) { const id=identity(item);return !!id&&entries.get(entryKey(id))?.state==='yes'; },
      summary(items) {
        const counts={yes:0,no:0,pending:0,unknown:0,login:new Set()};
        for(const item of items||[]) {
          const id=identity(item),entry=id&&entries.get(entryKey(id)),state=entry?.state||(!id?'unknown':'pending');
          if(state==='login')counts.login.add(id.platform);else counts[state]++;
        }
        return {...counts,login:[...counts.login]};
      },
      reset() {epoch++;entries.clear();bulk.clear();queue=[];oauth=null;},
      dispose() {disposed=true;epoch++;queue=[];}
    };
  }
  const api={identity,create};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DeckLiveFollows=api;
})(typeof window==='object'?window:globalThis);
