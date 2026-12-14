(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckWorkflowUpgrades=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const finite=value=>typeof value==='number'&&Number.isFinite(value);
  function timeline(items,rules={},now=Date.now(),startIndex=0){
    let elapsed=0,exact=true,stopped=false,segment='';
    return items.map((item,index)=>{
      const rule=rules[item.segment]||{},live=!!item.live,known=!live&&finite(item.duration)&&item.duration>0;
      const seconds=known?Math.max(0,item.duration-Math.max(0,item.position||0))/(finite(item.speed)&&item.speed>0?item.speed:1):null;
      const past=index<startIndex,start=exact&&!stopped&&!past?now+elapsed*1000:null;
      const row={...item,index,seconds,start,finish:start!==null&&seconds!==null&&!item.paused?start+seconds*1000:null,offset:elapsed,lowerBound:!exact,past,stopped,segmentStart:segment!==item.segment};
      if(!past){if(seconds!==null)elapsed+=seconds;else exact=false;if(item.paused)exact=false;}
      const last=index===items.length-1||items[index+1].segment!==item.segment;
      if(!past&&last&&item.segment&&(rule.repeat||rule.stop||rule.maxMinutes>0))stopped=true;
      segment=item.segment;return row;
    });
  }
  function account(value){
    let url;try{url=new URL(String(value||'').trim());}catch(_){return null;}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port)return null;
    const host=url.hostname.toLowerCase().replace(/^www\./,''),parts=url.pathname.split('/').filter(Boolean);
    let platform='',id='';
    if(host==='twitch.tv'||host==='kick.com'){
      if(parts.length!==1||!/^[\w-]{1,100}$/.test(parts[0])||['videos','directory','search','clips','login','settings'].includes(parts[0].toLowerCase()))return null;
      platform=host==='kick.com'?'kick':'twitch';id=parts[0].toLowerCase();
    }else if(host==='youtube.com'){
      let handle='';try{handle=decodeURIComponent(parts[0]||'');}catch(_){return null;}
      platform='youtube';if(parts.length===2&&parts[0]==='channel'&&/^UC[\w-]{22}$/.test(parts[1]))id=parts[1];
      else if(parts.length===1&&/^@[\w.\-\u0080-\uffff]{1,100}$/.test(handle))id=handle.toLowerCase();else return null;
    }else return null;
    return {platform,id,key:platform+':'+id,url:platform==='youtube'?'https://www.youtube.com/'+(id.startsWith('@')?id:'channel/'+id):'https://'+(platform==='twitch'?'www.twitch.tv':'kick.com')+'/'+id};
  }
  function creators(raw){
    const result={version:1,revision:Number.isSafeInteger(raw?.revision)&&raw.revision>=0?raw.revision:0,people:[]},used=new Set();
    for(const person of Array.isArray(raw?.people)?raw.people:[]){
      if(!person||!String(person.id||'').trim()||!String(person.name||'').trim())continue;
      const accounts=[];for(const value of Array.isArray(person.accounts)?person.accounts:[]){const a=account(value?.url||value);if(a&&!used.has(a.key)){used.add(a.key);accounts.push(a);}}
      result.people.push({id:String(person.id).slice(0,100),name:String(person.name).trim().slice(0,100),accounts});
    }return result;
  }
  function linkCreator(raw,{id,name,urls}){
    const state=creators(raw),accounts=urls.map(account);if(!name.trim())throw Error('Enter a creator name.');
    if(!accounts.length||accounts.some(a=>!a))throw Error('Use Twitch/Kick channel URLs or YouTube channel IDs/handles. Video links are not creator accounts.');
    if(new Set(accounts.map(a=>a.key)).size!==accounts.length)throw Error('Remove the repeated account.');
    for(const a of accounts){const owner=state.people.find(p=>p.id!==id&&p.accounts.some(b=>b.key===a.key));if(owner)throw Error(a.url+' already belongs to '+owner.name+'. Unlink it there first.');}
    const entry={id:id||'creator-'+Date.now()+'-'+Math.random().toString(36).slice(2),name:name.trim().slice(0,100),accounts};
    state.people=state.people.filter(p=>p.id!==entry.id);state.people.push(entry);state.revision++;return state;
  }
  function capabilities({route='none',live=false,dvr=false,seekable=false,dsp=false,adaptive=false,captions=false,capture=false}={}){
    const mpv=route==='mpv',native=route==='native',yt=route==='youtube',tw=route==='twitch',page=route==='page',control=native||yt||tw||page||mpv;
    const out=(id,label,state,reason)=>({id,label,state,reason});
    return [out('transport','Play / pause',control?'available':'unavailable',control?'Controlled by the current player.':'This source has no controllable player.'),
      out('seek','Seek',control&&(!live||dvr||seekable)?'available':live?'conditional':'unavailable',live?'Live seeking needs a DVR window supplied by the stream.':'Available after duration and player position are known.'),
      out('speed','Playback speed',native||yt||page||mpv?'available':'unavailable',tw?'The Twitch embed does not expose speed control.':'Rate support depends on this media/player.'),
      out('audio','Volume / mute',control?'available':'unavailable','Uses the current player audio controls.'),
      out('dsp','Audio effects and meters',native&&dsp?'available':'unavailable',native?'Requires an attached audio processing graph.':'Embedded page audio is outside Deck’s native audio graph.'),
      out('capture','Frame capture',native?'conditional':page?'conditional':'unavailable',native?'Requires a decoded frame and capture permission for this source.':page?'Page capture depends on the site and player.':'Cross-origin embeds do not expose decoded frames.'),
      out('quality','Quality selection',native&&adaptive?'available':yt||tw||page||mpv?'conditional':'unavailable','Only variants exposed by the current source can be selected.'),
      out('captions','Captions',(native||mpv)&&captions?'available':yt||page||mpv?'conditional':'unavailable','Requires caption tracks supplied by the video or site.'),
      out('record','Recording',native&&capture?'conditional':'unavailable','Requires a capturable media stream and recording permission. Protected media may refuse capture.')];
  }
  const buckets=['grouping','summaries','translation','research'];
  function bucket(feature){const f=String(feature||'').toLowerCase();if(/translat|dubb|transcript-tools/.test(f))return 'translation';if(/research|factcheck|claim review|ask-video|ask a video|glossary|quiz/.test(f))return 'research';if(/topic|group|queue|upload|recommend|curat|playlist|tags|titles|search|duplicate|dj/.test(f))return 'grouping';return 'summaries';}
  function routing(raw){
    const clean=row=>({provider:String(row?.provider||''),model:String(row?.model||'').trim().slice(0,200),policy:['balanced','economy','quality'].includes(row?.policy)?row.policy:'balanced',fallback:row?.fallback===true});
    return {version:1,mode:raw?.mode==='features'?'features':'all',all:clean(raw?.all),features:Object.fromEntries(buckets.map(key=>[key,clean(raw?.features?.[key])]))};
  }
  function route(raw,feature){const config=routing(raw);return {...(config.mode==='all'?config.all:config.features[bucket(feature)]),bucket:bucket(feature)};}
  function retryable(error){return error?.name!=='AbortError'&&!/cancel|abort|401|403|key rejected|forbidden|no-key/i.test(String(error?.message||error))&&(/429|50[0234]|network|offline|timeout|empty reply|output room/i.test(String(error?.message||error)));}
  function recoveryReady({type,readyState=0,positionAt=0,startedAt=0}={}){return type==='media'?readyState>=2:type==='yt'||type==='page'?positionAt>=startedAt&&positionAt>0:type==='tw'||type==='emb';}
  function recoveryPosition(snapshot,ranges=[]){if(!finite(snapshot.position)||snapshot.position<0)return null;if(!snapshot.live)return snapshot.position;return snapshot.dvr&&ranges.some(([start,end])=>snapshot.position>=start&&snapshot.position<=end)?snapshot.position:null;}
  return {timeline,account,creators,linkCreator,capabilities,buckets,bucket,routing,route,retryable,recoveryReady,recoveryPosition};
});
