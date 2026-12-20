  const FW = window.DeckFeatureWorkflows;
  const FX = { ends: new Map(), cancelledEnds: new WeakSet(), recoveries: new WeakMap(), segments: new Map(), lastSync: new WeakMap(), bypassEnd: new Set() };
  const fxRead = (key, fallback = {}) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; } };
  const fxSave = (key, value) => localStorage.setItem(key, JSON.stringify(value));
  function fxButton(label, run) { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = run; return b; }
  function fxDialog(id, title) {
    const bd = msModal(id, '<h2></h2><div class="fx-body"></div><p class="fx-status" role="status"></p><div class="actions"></div>', 'ms-modal fx-workflow');
    bd.querySelector('h2').textContent = title;
    bd.querySelector('.actions').append(fxButton('Done', () => bd.remove())); return bd;
  }
  function fxInterval(el, run, ms) { const timer = setInterval(() => { if (!el.isConnected) clearInterval(timer); else run(); }, ms); return timer; }
  function fxCommand(label, run, hay) { deckPaletteExtra.push({ label, run, hay }); }
  deckSettingsSelect({ id: 'setReconnectIntent', key: 'deck_reconnect_intent', def: 'resume', section: 'Playback', label: 'After reconnecting a player', hint: 'Keep the watched position, return to live, or ask. An intentional pause stays paused.', options: [['resume','Resume watched moment'],['live','Return to live'],['ask','Ask after reconnecting']] });
  deckSettingsNumber({ id: 'setStreamGrace', key: 'deck_stream_end_grace', def: 15, min: 0, max: 300, section: 'Automation', label: 'Stream-end grace period (seconds)', hint: 'Wait through a brief outage before switching. Zero switches immediately.' });
  deckSettingsNumber({ id: 'setFairQueueMax', key: 'deck_fair_queue_max', def: 2, min: 1, max: 100, section: 'Playback', label: 'Maximum consecutive videos per channel or topic', hint: 'Fair queue rotation uses this limit when another channel or topic is available. Pins and the current item stay in place.' });
  deckSettingsToggle({ id:'setFairQueue', key:'deck_fair_queue', def:true, section:'Playback', label:'Fair rotation for shuffled and auto-filled queues', hint:'Spread channels or topics across the remaining queue.' });
  deckSettingsSelect({id:'setFairQueueGroup',key:'deck_fair_queue_group',def:'channel',section:'Playback',label:'Fair rotation groups',hint:'Apply the consecutive-video maximum to channels or topic metadata.',options:[['channel','Channels'],['topic','Topics (fall back to channel)']]});
  function fxRecoveryEvidence(i, reason, message) {
    const text = String(message || ''), s = slots[i], m = pbMedia(i);
    if (!navigator.onLine) return { state: 'Offline', detail: 'The computer is offline. Reconnect, then retry.', action: 'Retry when online' };
    if (/sign.?in|log.?in|unauth|401\b|token expired/i.test(text)) return { state:'Signed out', detail:text || 'This source requires a signed-in session.', action:'Sign in / open source' };
    if (reason === 'owner-blocked' || /403\b|geo.?block|embedding.*disabled/i.test(text)) return { state:'Playback blocked', detail:text || 'This provider refused embedded playback.', action:'Open source' };
    if (reason === 'gone' || /not found|deleted|404\b/i.test(text)) return { state:'Unavailable', detail:text || 'This item is no longer available.', action:'Open source' };
    const isLiveKind = !!(s && s.parsed && (['twitch', 'kick', 'youtube-channel'].includes(s.parsed.kind) || (s.parsed.kind === 'youtube' && typeof deckYtSlotLive === 'function' && deckYtSlotLive(s))));
    if (isLiveKind && liveStatus[s?.url] === 'off') return { state:'Stream offline', detail:'The latest provider check reports this stream offline.', action:'Retry' };
    if (m && !m.error && m.readyState < 3 && m.networkState !== 3) return { state:'Buffering', detail:text || 'Waiting for playable media data.', action:'Retry' };
    return { state: reason === 'resolving' ? 'Resolving source' : 'Temporarily unavailable', detail:text || 'No reliable provider response is available yet.', action:'Retry' };
  }
  const fxOffline = wdShowOffline;
  wdShowOffline = function(i,msg,reason) { const result = fxOffline.apply(this,arguments), el = frames[i]?.querySelector('.slot-offline'); if (!el) return result; const evidence = fxRecoveryEvidence(i,reason,msg); el.dataset.recoveryState = evidence.state; el.querySelector('.so-title').textContent=evidence.state; el.querySelector('.so-msg').textContent=evidence.detail; const open=el.querySelector('.so-open'); if (/Signed out|blocked|Unavailable/.test(evidence.state)) open.textContent=evidence.action; el.querySelector('.so-retry').disabled=!navigator.onLine; return result; };
  window.addEventListener('online',()=>frames.forEach(f=>{const b=f?.querySelector('.so-retry');if(b)b.disabled=false;}));
  function fxRecover(i, run) {
    const owner=slots[i]; if(!owner)return run();
    const previous=FX.recoveries.get(owner);if(previous?.timer)clearInterval(previous.timer);
    const p=pbPos(i), intent=localStorage.getItem('deck_reconnect_intent')||'resume', paused=!!owner.userPaused || !!p?.paused;
    const rec={at:Date.now(),t:p?.t??previous?.t,paused:paused||(!p&&!!previous?.paused),intent,timer:0};FX.reconnectDialogs?.get(owner)?.remove();FX.recoveries.set(owner,rec);
    const result=run();if(result===false){FX.recoveries.delete(owner);return result;} if(paused){owner.userPaused=true;dkSlotPlay(i,false);}
    const timer=rec.timer=setInterval(()=>{
      if(FX.recoveries.get(owner)!==rec){clearInterval(timer);return;}
      if(slots[i]!==owner||Date.now()-rec.at>30000){clearInterval(timer);FX.recoveries.delete(owner);return;}
      const now=pbPos(i);if(!now||now.type==='media'&&now.el.readyState<1)return;
      if(now.type==='yt'&&!(PB.yt[i]?.at>rec.at))return;
      if(now.type!=='media'&&Date.now()-rec.at<1000)return;
      clearInterval(timer);FX.recoveries.delete(owner);
      const apply=choice=>{if(slots[i]!==owner)return; if(choice==='live'&&pbLive(i))llbGoLive(i);else if(Number.isFinite(rec.t)){const media=pbMedia(i),ranges=[];try{for(let k=0;k<(media?.seekable.length||0);k++)ranges.push([media.seekable.start(k),media.seekable.end(k)]);} catch (_e) { deckDebugCatch('223-feature-workflows', _e); }const position=DeckWorkflowUpgrades.recoveryPosition({position:rec.t,live:pbLive(i),dvr:pbLive(i)},ranges);if(position!==null)ptSeek(i,position,{history:false});} if(paused)dkSlotPlay(i,false);else dkSlotPlay(i,true);};
      if(intent==='ask'){dkSlotPlay(i,false);const bd=fxDialog('fxReconnect','Player reconnected');(FX.reconnectDialogs??=new WeakMap()).set(owner,bd);bd.querySelector('.fx-body').textContent=paused?'This player was paused. Your choice keeps it paused.':'Choose where playback should continue.';for(const [label,choice] of [['Resume watched moment','resume'],['Return to live','live']]){const b=fxButton(label,()=>{apply(choice);bd.remove();});b.disabled=choice==='live'&&!pbLive(i);bd.querySelector('.actions').prepend(b);}}
      else apply(intent);
    },100);
    return result;
  }
  const fxRetry=slotRetry,fxReload=slotReload;
  slotRetry=function(i){return fxRecover(i,()=>fxRetry.apply(this,arguments));};
  slotReload=function(i){return fxRecover(i,()=>fxReload.apply(this,arguments));};
  function fxCancelEnd(i) { const rec=FX.ends.get(i);if(rec){clearInterval(rec.timer);rec.el.remove();FX.cancelledEnds.add(rec.owner);FX.ends.delete(i);}return !!rec; }
  function fxGrace(i,live,run) {
    const owner=slots[i],seconds=Math.max(0,Math.min(300,+(localStorage.getItem('deck_stream_end_grace')??15)));
    if(!owner||!(live||streamEndIsLive(i))||FX.bypassEnd.has(i)||!seconds)return false;
    if(FX.cancelledEnds.has(owner)||FX.ends.has(i))return true;
    const el=document.createElement('div');el.className='fx-end-grace';const text=document.createElement('span');el.append(text,fxButton('Cancel',()=>fxCancelEnd(i)));frames[i].append(el);
    const rec={owner,el,deadline:Date.now()+seconds*1000,timer:0,initialStatus:liveStatus[owner.url],started:Date.now()};FX.ends.set(i,rec);
    const tick=()=>{if(slots[i]!==owner){fxCancelEnd(i);return;}text.textContent='Stream ended · waiting '+Math.max(0,Math.ceil((rec.deadline-Date.now())/1000))+'s before switching';if(Date.now()>=rec.deadline){clearInterval(rec.timer);el.remove();FX.ends.delete(i);FX.bypassEnd.add(i);Promise.resolve(run()).catch(e=>deckWarn('stream-grace',e)).finally(()=>FX.bypassEnd.delete(i));}};
    rec.timer=setInterval(tick,250);tick();return true;
  }
  const fxEnd=deckEndAction,fxAuto=deckAutoplayNext;
  deckEndAction=function(i,live){if(fxGrace(i,live,()=>fxEnd.apply(this,arguments)))return true;return fxEnd.apply(this,arguments);};
  deckAutoplayNext=async function(i){if(fxGrace(i,false,()=>fxAuto.apply(this,arguments)))return true;return fxAuto.apply(this,arguments);};
  const fxAlive=wdAlive;wdAlive=function(i){const r=fxAlive.apply(this,arguments);const rec=FX.ends.get(i),m=pbMedia(i),tw=TWS[i];if(rec&&((rec.initialStatus==='off'&&liveStatus[rec.owner.url]==='on')||(m&&!m.paused&&!m.ended&&m.readyState>=3)||(tw?.at>rec.started&&tw.playback==='Playing'))){clearInterval(rec.timer);rec.el.remove();FX.ends.delete(i);}return r;};
  document.addEventListener('playing',e=>{const i=pbSlotOfEl(e.target);if(i>=0&&slots[i]){FX.cancelledEnds.delete(slots[i]);const rec=FX.ends.get(i);if(rec){clearInterval(rec.timer);rec.el.remove();FX.ends.delete(i);}}},true);
  function fxSyncRows() {
    const all=latAll(),latencies=Object.values(all).map(x=>x.lat),target=latencies.length?Math.max(...latencies):null;
    return slots.slice(0,layoutCount).flatMap((s,i)=>{if(!s)return [];const e=all[i],p=pbPos(i),members=grpMembers(i).filter(k=>k!==i),ref=members.map(k=>pbPos(k)).find(Boolean);const y=PB.yt[i],fresh=p?.type==='media'||!y||Date.now()-(y.at||0)<6000;
      return [{slot:i,name:s.label||s.url,offset:e?target-e.lat:p&&ref&&!pbLive(i)?p.t-ref.t:null,confidence:e?/estimate/i.test(e.src)?'estimated':'measured':p&&ref&&fresh?p.type==='media'?'measured':'estimated':'unavailable',source:e?.src|| (p&&ref?'group media clocks':'No shared timing'),lastSync:FX.lastSync.get(s)||LAT.cool[i]||null}];});
  }
  const fxAlign=latAlignTick;latAlignTick=function(){const r=fxAlign.apply(this,arguments);for(const [i,e]of Object.entries(LAT.info))if(e.state==='seeking'||e.state==='easing')FX.lastSync.set(slots[i],Date.now());return r;};
  function fxSyncOpen(){const bd=fxDialog('fxSync','Synchronization confidence and drift'),box=bd.querySelector('.fx-body');const paint=()=>{box.replaceChildren();for(const r of fxSyncRows()){const row=document.createElement('div');row.className='fx-row';row.textContent='Slot '+(r.slot+1)+' · '+r.name+' · offset '+(r.offset==null?'unavailable':r.offset.toFixed(2)+'s')+' · '+r.confidence+' · '+r.source+' · last correction '+(r.lastSync?new Date(r.lastSync).toLocaleTimeString():'none recorded');if(r.offset!=null&&r.slot!==activeSlot&&!pbLive(r.slot))row.append(fxButton('Align to active clock',()=>fxSyncAlign(r.slot)));box.append(row);}box.append(fxButton('Live alignment controls',latPanel));};paint();fxInterval(bd,paint,1500);}
  function fxSyncAlign(i,leader=activeSlot){const ref=pbPos(leader);if(!ref||i===leader||pbLive(i)||pbLive(leader)||!grpMembers(i).includes(leader))return false;const ok=ptSeek(i,ref.t,{history:false});if(ok){FX.lastSync.set(slots[i],Date.now());FX.lastSync.set(slots[leader],Date.now());}return ok;}
  function fxQueueKey(item){const info=deckVinfoGet(item.url)||{},channel=deckChannelOf(item.url),key=item.channel||info.channelId||info.channel||channel?.channel||'';return String(localStorage.getItem('deck_fair_queue_group')==='topic'?(item.topic||info.topic||key):key).toLowerCase();}
  function fxRotate(){const current=ytQueue[ytQueueIndex],prefix=ytQueue.slice(0,ytQueueIndex+1),result=FW.fairOrder(ytQueue.slice(ytQueueIndex+1),+(localStorage.getItem('deck_fair_queue_max')||2),fxQueueKey,prefix);ytQueue.splice(ytQueueIndex+1,ytQueue.length,...result.items);ytQueueIndex=current?ytQueue.indexOf(current):ytQueueIndex;saveQueue();renderQueue();return result;}
  function fxQueueItemSpeed(it,ctx,kindHint){const kind=kindHint||parseUrl(it.url)?.kind||'',local=kind.startsWith('local'),ch=deckChannelOf(it.url),defaults=ctx?.spd||spdAll(),profile=ctx?.profiles||deckSpdProfiles(),base=(local?appSettings.speedLocal:appSettings.speedYoutube)||1,category=deckSpdCat(it.url,kind),platform=deckUpNextPlat(kind),channel=ch?.channel?ch.platform+':'+String(ch.channel).toLowerCase():ch?.name?ch.platform+':name:'+String(ch.name).toLowerCase():null;let learned={};if(ctx?ctx.cprefOnVal:cprefOn()){if(ctx&&channel){const rec=Object.assign({},ctx.cpref[channel]||{});const sp=defaults.chan[channel];if(sp&&isFinite(sp.v))rec.speed=sp.v;if(rec.volume!=null||rec.quality||rec.speed!=null)learned=Object.assign(rec,{key:channel,name:rec.name||ch?.name||ch?.channel});}else learned=cprefGet(it.url)||{};}const layers=[{source:'App',values:{speed:base}}];if(profile.on&&base===1)layers.push({source:'Listening profile',values:{speed:profile[category]}});layers.push({source:'Platform',values:{speed:defaults.plat[platform]}},{source:'Learned channel',values:learned},{source:'Channel',values:{speed:defaults.chan[channel]?.v}},{source:'Playlist',values:(ctx?ctx.playlist||{}:fxRead(PT_PLAYLIST_KEY))[it.playbackPlaylist]},{source:'Item',values:(ctx?ctx.imemOnVal:imemOn())?{speed:ctx?ctx.speedMem?.[deckCanonUrl(it.url)]:fxRead('deck_speed_mem_v1')[deckCanonUrl(it.url)],...imemGet(it.url)}:{}});return PT.resolve(layers).speed?.value||base;}
  function fxQueueDuration(...values) { return values.map(Number).find(n=>Number.isFinite(n)&&n>0)||null; }
  function fxQueueEstimateItems() {
    // The queue header describes every queued item, independently of the
    // selected index, visible rows, filters or collapsed groups.
    const playing=new Map(),used=new Set(),resumeSnapshot={resume:typeof deckProgressMapCached==='function'?deckProgressMapCached(RESUME_KEY):loadResumeMap()};
    const players=slots.flatMap((s,i)=>{const p=s?pbPos(i):null;return p?[{s,i,p}]:[];});
    const order=ytQueue.map((_,k)=>k);
    if(ytQueue[ytQueueIndex])order.unshift(...order.splice(ytQueueIndex,1));
    for(const k of order){
      const active=players.find(({s,i})=>!used.has(i)&&deckQueueItemMatchesSlot(ytQueue[k],s));
      // A repeated URL is a separate queue entry. Use a player's clock once,
      // preferring the selected occurrence over an earlier duplicate.
      if(active){playing.set(k,active);used.add(active.i);}
    }
    const fxCprefOn=cprefOn(),fxImemOn=imemOn();const fxCtx={spd:spdAll(),profiles:deckSpdProfiles(),cprefOnVal:fxCprefOn,imemOnVal:fxImemOn,cpref:fxCprefOn?cprefAll():{},playlist:fxRead(PT_PLAYLIST_KEY),speedMem:fxImemOn?fxRead('deck_speed_mem_v1'):null};
    return ytQueue.map((it,k)=>{
      const info=deckVinfoGet(it.url)||{},resume=getResume(it.url,resumeSnapshot),kind=parseUrl(it.url)?.kind;
      const active=playing.get(k),p=active?.p;
      return {url:it.url,
        duration:fxQueueDuration(p?.dur,info.durSec,info.duration,it.durSec,it.duration,it.dur,deckDurSec(it.len),resume?.dur),
        position:p?p.t:resume?.t||0,
        speed:active?slotSpeed(active.i):fxQueueItemSpeed(it,fxCtx,kind),
        live:info.live===true||it.live===true||/^(twitch|kick|youtube-channel)$/.test(kind)||(active?pbLive(active.i):false),
        paused:!!p?.paused,playing:!!p&&!p.paused};
    });
  }
  function fxQueueEstimate(){return FW.queueEstimate(fxQueueEstimateItems());}
  const fxFactsAsked=new Set();
  let fxFinishCache={key:0,text:''};
  function fxFinishText(ms){const min=Math.floor(ms/60000);if(fxFinishCache.key!==min)fxFinishCache={key:min,text:new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})};return fxFinishCache.text;}
  function fxQueuePaint(){
    if(!DeckPanelRuntime.owns('queue'))return;
    let el=FX.estimateEl&&FX.estimateEl.isConnected?FX.estimateEl:document.querySelector('.fx-queue-estimate');
    if(!el){el=document.createElement('div');el.className='fx-queue-estimate';queueList?.before(el);el.append(document.createElement('span'),fxButton('Timeline…',()=>wuTimelineOpen()),fxButton('Library rules…',fxQueueOpen));}
    FX.estimateEl=el||null;
    if(!el)return;
    const rules=fxRead('deck_queue_segments_v1');
    const ruleKeys=rules?Object.keys(rules):[];
    const hasRules=ruleKeys.length>0;
    if(hasRules){
      const ruleDefSig=ruleKeys.sort().map(id=>{const rl=rules[id];return id+':'+(rl?.name||'')+':'+(rl?.order||'')+':'+(rl?.repeat?1:0)+':'+(rl?.stop?1:0);}).join(';');
      const segSig=ytQueue.length+'|'+ruleDefSig+'|'+ytQueue.map(i=>i.segment||'').join(',')+'|'+ytQueue.map(i=>i.url||'').join(',');
      const rows=queueList?queueList.querySelectorAll('.queue-item'):null;
      let needPaint=FX.lastSegSig!==segSig;
      if(!needPaint&&rows&&rows.length){
        let byUrlCheck=null;
        for(let k=0;k<rows.length;k++){
          const row=rows[k];
          let item=ytQueue[k];
          if(!item||item.url!==row._qurl){if(!byUrlCheck){byUrlCheck=new Map();for(const it of ytQueue)byUrlCheck.set(it.url,it);}item=byUrlCheck.get(row._qurl)||ytQueue[k];}
          const hasRule=!!(item?.segment&&rules[item.segment]);
          const hasTag=!!row.querySelector('.fx-segment-label');
          if(hasRule!==hasTag){needPaint=true;break;}
        }
      }
      if(needPaint){
        FX.lastSegSig=segSig;
        let byUrl=null;
        rows?.forEach((row,k)=>{
          let item=ytQueue[k];
          if(!item||item.url!==row._qurl){if(!byUrl){byUrl=new Map();for(const it of ytQueue)byUrl.set(it.url,it);}item=byUrl.get(row._qurl)||ytQueue[k];}
          const rule=rules[item?.segment];let tag=row.querySelector('.fx-segment-label');
          if(!rule){tag?.remove();return;}
          if(!tag){tag=document.createElement('small');tag.className='fx-segment-label';(row.querySelector('.q-label')||row).append(tag);}
          const text='Segment: '+rule.name+' / '+rule.order+(rule.repeat?' / repeat':'')+(rule.stop?' / stop at boundary':'');if(tag.textContent!==text)tag.textContent=text;
        });
      }
    } else {
      FX.lastSegSig='';
      if(queueList?.querySelector('.fx-segment-label')){
        queueList.querySelectorAll('.fx-segment-label').forEach(tag=>tag.remove());
      }
    }
    const items=fxQueueEstimateItems(),r=FW.queueEstimate(items);
    // Resolve missing lengths even for hidden rows, using the shared bounded,
    // deduplicated metadata queue and its retry limits. Cap per sweep so large
    // libraries do not flood IPC/network on render or 3s ticks.
    if(fxFactsAsked.size>1000)fxFactsAsked.clear();
    let fetched=0;
    for(const item of items){
      if(!item.live&&!item.duration&&!fxFactsAsked.has(item.url)){
        fxFactsAsked.add(item.url);
        deckVideoFactsFetch(item.url);
        if(++fetched>=12)break;
      }
    }
    if(el.hidden!==!ytQueue.length)el.hidden=!ytQueue.length;
    const open=[r.live?r.live+' live':'',r.unknown?r.unknown+' without a length':''].filter(Boolean).join(', ');
    const playlistRule=deckPlAutoRule(deckPlQueueSig()),boundary=ytQueue.slice(Math.max(0,ytQueueIndex)).some(item=>{const rule=rules[item.segment];return rule&&(rule.repeat||rule.stop||rule.maxMinutes>0);})||!!(playlistRule?.repeatOne||playlistRule?.loop);
    const remaining=FW.queueFinish(items,{index:ytQueueIndex,running:!!items[ytQueueIndex]?.playing,automatic:!!queueAutoplay.checked,boundary,parallel:items.filter(item=>item.playing).length>1});
    const total='All queued: '+(r.complete?'':'at least ')+fmtTime(r.seconds)+' playtime'+(open?' + '+open:'');
    const schedule='From current: '+(remaining.complete?'':'at least ')+fmtTime(remaining.seconds)+(remaining.finish?' · estimated finish '+fxFinishText(remaining.finish):' · '+remaining.reason.toLowerCase());
    const title=total+' · '+schedule;if(el.title!==title)el.title=title;
    const text=r.complete?fmtTime(r.seconds)+' in library':fmtTime(r.seconds)+(r.unknown||r.live?'+ in library':' in library'),span=el.querySelector('span');if(span.textContent!==text)span.textContent=text;
  }
  deckHookAfter('renderQueue','223-estimate',fxQueuePaint,{order:deckWrapperOrder()});deckEvery(3000,fxQueuePaint,{when:()=>DeckPanelRuntime.owns('queue')&&ytQueue.length>0});
  const fxFill=smartFillOnce;smartFillOnce=async function(){const result=await fxFill.apply(this,arguments);if(result&&localStorage.getItem('deck_fair_queue')!=='0')fxRotate();return result;};
  const fxPlaylistPlay=deckPlPlay;deckPlPlay=function(name,index,shuffle){const r=fxPlaylistPlay.apply(this,arguments);if((shuffle||deckPlAutoRule(name)?.shuffle)&&localStorage.getItem('deck_fair_queue')!=='0')fxRotate();return r;};
  function fxSegmentRule(item){return item&&item.segment?fxRead('deck_queue_segments_v1')[item.segment]:null;}
  function fxSegmentAdvance(i){return null;}
  let fxSegmentTickAt=Date.now();setInterval(()=>{const now=Date.now(),delta=Math.min(1000,now-fxSegmentTickAt);fxSegmentTickAt=now;const current=ytQueue[ytQueueIndex];if(!current||!current.segment)return;if(!fxSegmentRule(current))return;const i=slots.findIndex(s=>s&&deckQueueItemMatchesSlot(current,s));if(i<0||pbPos(i)?.paused!==false)return;const state=FX.segments.get(current.segment)||{elapsed:0,visited:[]};state.elapsed+=delta;FX.segments.set(current.segment,state);},500);
  const fxSegmentAuto=deckAutoplayNext;deckAutoplayNext=async function(i){const result=fxSegmentAdvance(i);if(result!==null)return result;return fxSegmentAuto.apply(this,arguments);};
  window.addEventListener('ended',e=>{const i=Number(e.target.closest?.('.screen-frame')?.dataset.slot);if(!Number.isInteger(i)||!slots[i]||!fxSegmentRule(ytQueue[ytQueueIndex]))return;const r=fxSegmentAdvance(i);if(r!==null){e.stopImmediatePropagation();e.stopPropagation();}},true);
  function fxQueueOpen(){const bd=fxDialog('fxQueue','Queue segments and fair rotation'),box=bd.querySelector('.fx-body');box.innerHTML='<p>Assign a contiguous range to a segment. Pins and the playing item keep their positions when rotating.</p><label>Segment name <input data-fx="name" maxlength="60" value="Segment"></label><div class="fx-row"><label>First item <input data-fx="from" type="number" min="1" value="1"></label><label>Last item <input data-fx="to" type="number" min="1"></label></div><label>Order <select data-fx="order"><option value="ordered">Queue order</option><option value="shuffle">Shuffle within segment</option></select></label><label>Maximum wall time (minutes, 0 = unlimited) <input data-fx="minutes" type="number" min="0" max="1440" value="0"></label><label><input data-fx="repeat" type="checkbox"> Repeat segment</label><label><input data-fx="stop" type="checkbox" checked> Stop at segment boundary</label><div data-fx="rules"></div>';
    const q=k=>box.querySelector('[data-fx="'+k+'"]');q('to').value=ytQueue.length;const status=bd.querySelector('.fx-status');
    const paint=()=>{q('rules').replaceChildren();for(const [id,rule]of Object.entries(fxRead('deck_queue_segments_v1'))){const row=document.createElement('div');row.className='fx-row';row.append(document.createTextNode(rule.name+' · '+rule.order+' · '+ytQueue.filter(it=>it.segment===id).length+' items'),fxButton('Remove rule',()=>{const all=fxRead('deck_queue_segments_v1');delete all[id];fxSave('deck_queue_segments_v1',all);for(const it of ytQueue)if(it.segment===id)delete it.segment;saveQueue();paint();}));q('rules').append(row);}};
    bd.querySelector('.actions').prepend(fxButton('Save segment',()=>{const from=+q('from').value-1,to=+q('to').value-1;if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<from||to>=ytQueue.length){status.textContent='Choose a valid queue range.';return;}const id=crypto.randomUUID(),all=fxRead('deck_queue_segments_v1');all[id]={name:q('name').value.trim()||'Segment',order:q('order').value,maxMinutes:Math.max(0,Math.min(1440,+q('minutes').value||0)),repeat:q('repeat').checked,stop:q('stop').checked};fxSave('deck_queue_segments_v1',all);for(let k=from;k<=to;k++)ytQueue[k].segment=id;saveQueue();renderQueue();paint();status.textContent='Segment saved.';}),fxButton('Rotate remaining queue',()=>{const r=fxRotate();status.textContent=r.constrained?'Rotated. Some runs exceed the limit because alternatives or unpinned positions were unavailable.':'Rotated within the configured maximum.';}));paint();}
  function fxChapters(i){const m=pbMedia(i);if(m?._chapters?.length)return m._chapters;const nodes=frames[i]?.querySelectorAll('.deck-chapters button[data-t]');return Array.from(nodes||[]).map(b=>({t:+b.dataset.t,title:b.title||b.textContent}));}
  function fxChapterOpen(i=activeSlot){const bd=fxDialog('fxChapters','Search chapters · Slot '+(i+1)),box=bd.querySelector('.fx-body'),input=document.createElement('input'),list=document.createElement('div');input.type='search';input.placeholder='Filter chapter names';input.setAttribute('aria-label','Filter chapters');box.append(input,list);const owner=slots[i];const paint=()=>{list.replaceChildren();for(const c of fxChapters(i).filter(c=>c.title.toLowerCase().includes(input.value.toLowerCase()))){const b=fxButton(fmtTime(c.t)+' · '+c.title,()=>{if(slots[i]===owner)deckSeekSlot(i,c.t);bd.remove();});b.className='fx-row';list.append(b);}if(!list.children.length)list.textContent='No matching chapters.';};input.oninput=paint;input.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus();}if(e.key==='Enter')list.querySelector('button')?.click();};list.onkeydown=e=>{const buttons=Array.from(list.querySelectorAll('button')),k=buttons.indexOf(document.activeElement);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,k+(e.key==='ArrowDown'?1:-1)))]?.focus();}};paint();input.focus();}
  fxCommand('Search chapters in active recording…',()=>fxChapterOpen(),'chapter navigator keyboard filter');fxCommand('Queue segments and fair channel rotation…',fxQueueOpen,'queue rules shuffle repeat maximum videos limit finish');fxCommand('Synchronization confidence and drift…',fxSyncOpen,'sync confidence offset timing');
  Object.assign(window.__deck25,{workflowRecoveryEvidence:fxRecoveryEvidence,workflowGrace:fxGrace,workflowCancelGrace:fxCancelEnd,workflowSync:fxSyncRows,workflowSyncAlign:fxSyncAlign,workflowQueueEstimate:fxQueueEstimate,workflowRotate:fxRotate,workflowQueueOpen:fxQueueOpen,workflowChapters:fxChapterOpen,workflowSegmentAdvance:fxSegmentAdvance});
