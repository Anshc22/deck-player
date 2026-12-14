  // Pack through the shared permutation: mixer, chat, sleep and history follow.
  let continuityLayout = layoutCount, continuityRelayout = false;
  deckHook('applyLayout', 'stream-continuity-pack', (next, args) => {
    if (continuityRelayout) return next(args);
    const wanted = layoutCount, previous = continuityLayout;
    if (wanted < previous) {
      const occupied = [], empty = [];
      for (let i=0;i<MAX_SLOTS;i++) (slots[i] ? occupied : empty).push(i);
      continuityRelayout = true; layoutCount = previous;
      let moved = !slots.slice(0,wanted).some(s=>!s) || !slots.slice(wanted).some(Boolean);
      try {
        if(!moved)moved = deckReorderSlots(occupied.concat(empty));
        // Closing uses the normal teardown path: media, audio, chat, timers,
        // resume memory and session persistence all lose the excess owners.
        if(moved)for(let i=MAX_SLOTS-1;i>=wanted;i--)if(slots[i])closeSlot(i);
      }
      finally { layoutCount = moved ? wanted : previous; continuityRelayout = false; }
    }
    continuityLayout = layoutCount;
    return next(args);
  }, {order:-100000});

  function deckSlotPlaybackFlags(i) {
    const s=slots[i]; if(!s)return {};
    const paused=dkSlotPaused(i);
    return {userPaused:paused==null?!!s.userPaused:paused,muted:!!s.muted,volume:s.volume,solo:!!s.solo,duckLevel:s.duckLevel};
  }

  // Configure autoplay before mounting and reapply current intent at readiness.
  const continuityBuild=buildIframe;
  let continuityOwner=null;
  buildIframe=function(parsed,muted){
    const owner=slots.find(s=>s?.parsed===parsed),paused=owner?!!owner.userPaused:!!parsed._startPaused;
    parsed._startPaused=paused;
    const previousOwner=continuityOwner;continuityOwner=owner;
    let node;
    try{node=continuityBuild.apply(this,arguments);}finally{continuityOwner=previousOwner;}
    const apply=()=>{
      const i=slots.indexOf(owner);
      if(i<0||!screens[i].contains(node))return;
      if(paused||owner.userPaused)dkSlotPlay(i,!owner.userPaused);
      applyAudioStates();
    };
    for(const f of node.matches('iframe')?[node]:node.querySelectorAll('iframe')){
      if(paused&&/^https?:/.test(f.src)){
        const src=new URL(f.src);
        if(src.searchParams.has('autoplay')){src.searchParams.set('autoplay',/twitch|kick/.test(src.hostname)?'false':'0');f.src=src.href;}
        if(src.searchParams.has('auto_play')){src.searchParams.set('auto_play','false');f.src=src.href;}
      }
      f.addEventListener('load',apply,{once:true});
    }
    for(const m of node.matches('video,audio')?[node]:node.querySelectorAll('video,audio')){
      if(paused){m.autoplay=false;m.pause();}
      m.addEventListener('loadedmetadata',apply,{once:true});
    }
    return node;
  };

  const continuityNative=deckBuildNativePlayer;
  deckBuildNativePlayer=function(opts){
    const owner=continuityOwner||opts?.owner;
    const node=continuityNative.apply(this,arguments),m=node.querySelector('.nv-main');
    if(owner&&m){
      const apply=()=>{if(slots.includes(owner)&&m.isConnected&&owner.userPaused)m.pause();};
      if(owner.userPaused){m.autoplay=false;m.pause();}
      m.addEventListener('loadedmetadata',apply,{once:true});
    }
    return node;
  };

  function deckOnAirSlots(){
    const visible=slots.flatMap((s,i)=>s&&i<layoutCount?[{s,i}]:[]);
    const signature=JSON.stringify(visible.map(({s,i})=>[i,s.url,s.kind]));
    if(statusReadout.dataset.streams===signature&&statusReadout.querySelector('.onair-slot')){
      visible.forEach(({s,i},at)=>statusReadout.querySelectorAll('.onair-slot')[at]?.setAttribute('aria-label','Slot '+(i+1)+' · '+slotDisplayLabel(i)));
      return;
    }
    statusReadout.setAttribute('role','group');statusReadout.setAttribute('aria-label','Loaded streams');
    statusReadout.dataset.streams=signature;
    statusReadout.replaceChildren(document.createTextNode('ON AIR '));
    for(const {s,i}of visible){
      const b=document.createElement('button');b.type='button';b.className='onair-slot';b.dataset.noActionIcon='';
      b.dataset.tipUrl=s.url;b.dataset.tipHint='Focus slot '+(i+1);
      b.setAttribute('aria-label','Slot '+(i+1)+' · '+(s.label||s.kind));
      b.innerHTML=deckPlatSvg(s.parsed?.kind||s.kind)||deckIcon('play');
      b.onclick=()=>{const target=slots.indexOf(s);if(target>=0)setActiveSlot(target);};statusReadout.append(b);
    }
    const count=document.createElement('span');count.textContent=' · '+visible.length;statusReadout.append(count);
  }

  function deckReplaceMediaCard(url,label,caption){
    const card=document.createElement('div');card.className='replace-media';card.dataset.tipUrl=url;
    const v=deckVinfoGet(url),p=parseUrl(url),art=document.createElement('div');art.className='replace-art';art.innerHTML=deckPlatSvg(p?.kind||'youtube');
    const thumb=v.thumb||deckLiveThumb(url)||deckHistThumb(url)?.thumb;
    if(thumb){const img=document.createElement('img');img.alt='';img.src=thumb;img.onerror=()=>img.remove();art.append(img);}
    const avatar=document.createElement('span');avatar.className='replace-avatar';avatar.innerHTML=deckAvatarTag(url,28);
    if(v.avatar){const img=document.createElement('img');img.alt='';img.src=v.avatar;img.onerror=()=>img.remove();avatar.replaceChildren(img);}
    art.append(avatar);
    const text=document.createElement('div');text.className='replace-text';
    const tag=document.createElement('small');tag.textContent=caption;
    const title=document.createElement('b');title.textContent=v.title||label||p?.label||url;
    const channel=document.createElement('span');channel.textContent=v.channel||p?.channel||'';
    text.append(tag,title,channel);card.append(art,text);return card;
  }
  async function deckConfirmSlotReplace(i,url,label){
    const owner=slots[i];if(!owner)return {action:'replace',slot:i};
    const promise=deckConfirm('Replace slot '+(i+1)+'?','','Replace');
    const titleEl=document.getElementById('askTitle');
    const hint=document.getElementById('askHint');
    const okB=document.getElementById('askOk');
    const cards=document.createElement('div');cards.className='replace-media-list';
    const currentHost=document.createElement('div');currentHost.className='replace-current-host';
    const incomingCard=deckReplaceMediaCard(url,label,'Replace with');
    const incomingCap=incomingCard.querySelector('.replace-text small');
    const maxSlots=typeof MAX_SLOTS==='number'?MAX_SLOTS:16;
    const visCount=Math.max(1,Math.min(maxSlots,typeof layoutCount==='number'?layoutCount:1));
    const newSlotIdx=visCount<maxSlots?visCount:Array.from({length:maxSlots},(_,k)=>k).find(k=>!(slots[k]&&slots[k].url));
    let selectedTarget=i;
    const slotWrap=document.createElement('div');slotWrap.className='replace-slot-picker';
    const slotLbl=document.createElement('div');slotLbl.className='replace-slot-label';slotLbl.textContent='Open in slot';
    const slotRow=document.createElement('div');slotRow.className='replace-slot-row';
    const slotBtns=[];
    const syncSelected=(target)=>{
      selectedTarget=target;
      slotBtns.forEach(b=>{
        const on=b.dataset.slot===String(target);
        b.classList.toggle('is-selected',on);
        b.setAttribute('aria-pressed',String(on));
      });
      const isNew=target==='new';
      const targetSlot=!isNew&&slots[target]&&slots[target].url?slots[target]:null;
      if(targetSlot){
        currentHost.replaceChildren(deckReplaceMediaCard(targetSlot.url,slotDisplayLabel(target),'Currently in Slot '+(target+1)));
        currentHost.style.display='';
        if(incomingCap)incomingCap.textContent='Replace with';
        if(titleEl)titleEl.textContent='Replace slot '+(target+1)+'?';
        if(okB)okB.textContent='Replace';
      }else{
        currentHost.replaceChildren();
        currentHost.style.display='none';
        const num=isNew?(newSlotIdx+1):(target+1);
        if(incomingCap)incomingCap.textContent='Open in Slot '+num;
        if(titleEl)titleEl.textContent=isNew?('Open in new Slot '+num+'?'):('Open in empty Slot '+num+'?');
        if(okB)okB.textContent='Open';
      }
    };
    const confirmSelected=()=>{
      if(typeof __askClose!=='function')return;
      if(selectedTarget==='new')__askClose('__new_slot__');
      else if(selectedTarget===i)__askClose('__replace__');
      else __askClose('__slot__:'+selectedTarget);
    };
    for(let k=0;k<visCount;k++){
      const occ=!!(slots[k]&&slots[k].url);
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='replace-slot-btn'+(occ?' is-occ':' is-free')+(k===i?' is-current':'');
      btn.dataset.slot=String(k);
      btn.setAttribute('data-no-action-icon','');
      btn.textContent='Slot '+(k+1)+(occ?'':' · Empty');
      btn.title=occ?('Select occupied Slot '+(k+1)+': '+slotDisplayLabel(k)):('Select empty Slot '+(k+1));
      btn.addEventListener('click',()=>syncSelected(k));
      btn.addEventListener('dblclick',()=>{syncSelected(k);confirmSelected();});
      slotBtns.push(btn);
      slotRow.appendChild(btn);
    }
    if(Number.isInteger(newSlotIdx)&&newSlotIdx>=0&&newSlotIdx<maxSlots){
      const nb=document.createElement('button');
      nb.type='button';
      nb.className='replace-slot-btn is-new';
      nb.dataset.slot='new';
      nb.setAttribute('data-no-action-icon','');
      nb.textContent='+ New slot';
      nb.title='Expand layout and open in Slot '+(newSlotIdx+1);
      nb.addEventListener('click',()=>syncSelected('new'));
      nb.addEventListener('dblclick',()=>{syncSelected('new');confirmSelected();});
      slotBtns.push(nb);
      slotRow.appendChild(nb);
    }
    slotWrap.append(slotLbl,slotRow);
    cards.append(currentHost,incomingCard,slotWrap);
    syncSelected(i);
    if(hint){hint.replaceChildren(cards);hint.style.display='block';}
    const ok=await promise;
    if(cards.isConnected)cards.remove();
    if(!ok)return false;
    if(selectedTarget==='new')return {action:'new-slot',slot:newSlotIdx};
    if(selectedTarget!==i)return {action:'slot',slot:selectedTarget};
    return slots[i]===owner?{action:'replace',slot:i}:false;
  }
  async function deckConfirmLocalSlotAction(i,urls,labels){
    const list=Array.isArray(urls)?urls.filter(Boolean):[];
    if(!list.length)return 'cancel';
    const owner=slots[i];
    if(!owner||!owner.url)return 'replace';
    if(typeof __wireAsk==='function')__wireAsk();
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    const inp=document.getElementById('askInput'),okB=document.getElementById('askOk'),altB=document.getElementById('askAlt'),alt2B=document.getElementById('askAlt2');
    if(inp)inp.style.display='none';
    if(okB)okB.textContent='Replace';
    const count=list.length;
    const firstUrl=list[0];
    const firstLabel=(Array.isArray(labels)&&labels[0])||(typeof baseName==='function'&&typeof fileUrlToPath==='function'?baseName(fileUrlToPath(firstUrl)):firstUrl);
    const incomingLabel=count>1?(firstLabel+' (+'+(count-1)+' more)'):firstLabel;
    const incomingCaption=count>1?('Selected '+count+' local files'):'Incoming local file';
    const promise=askText('Slot '+(i+1)+' is occupied — add to queue, library, or replace?','','');
    const titleEl=document.getElementById('askTitle');
    const hint=document.getElementById('askHint');
    if(altB){altB.textContent=count>1?('Add all '+count+' to queue'):'Add to queue';altB.style.display='';}
    if(alt2B){alt2B.textContent=count>1?('Add all '+count+' to library'):'Add to library';alt2B.style.display='';}
    const cards=document.createElement('div');cards.className='replace-media-list';
    const currentSlotCardHost=document.createElement('div');currentSlotCardHost.className='replace-current-host';
    const incomingCard=deckReplaceMediaCard(firstUrl,incomingLabel,incomingCaption);
    const visCount=Math.max(1,Math.min(typeof MAX_SLOTS==='number'?MAX_SLOTS:16,typeof layoutCount==='number'?layoutCount:1));
    const maxSlots=typeof MAX_SLOTS==='number'?MAX_SLOTS:16;
    const allOccupied=Array.from({length:visCount},(_,k)=>k).every(k=>!!(slots[k]&&slots[k].url));
    const freeNewSlot=allOccupied?Array.from({length:maxSlots},(_,k)=>k).find(k=>!(slots[k]&&slots[k].url)):undefined;
    let selectedTarget=i;
    const slotWrap=document.createElement('div');slotWrap.className='replace-slot-picker';
    const slotLbl=document.createElement('div');slotLbl.className='replace-slot-label';slotLbl.textContent='Open in slot';
    const slotRow=document.createElement('div');slotRow.className='replace-slot-row';
    const slotBtns=[];
    const syncSelected=(target)=>{
      selectedTarget=target;
      slotBtns.forEach(b=>{
        const on=b.dataset.slot===String(target);
        b.classList.toggle('is-selected',on);
        b.setAttribute('aria-pressed',String(on));
      });
      const isNew=target==='new';
      const targetSlot=!isNew&&slots[target]&&slots[target].url?slots[target]:null;
      if(targetSlot){
        currentSlotCardHost.replaceChildren(deckReplaceMediaCard(targetSlot.url,slotDisplayLabel(target),'Currently in Slot '+(target+1)));
        currentSlotCardHost.style.display='';
        if(titleEl)titleEl.textContent='Slot '+(target+1)+' is occupied — add to queue, library, or replace?';
        if(okB){okB.textContent='Replace';okB.style.display='';}
      }else{
        currentSlotCardHost.replaceChildren();
        currentSlotCardHost.style.display='none';
        const num=isNew?(freeNewSlot+1):(target+1);
        if(titleEl)titleEl.textContent=isNew?('Open in new Slot '+num+'?'):('Open in empty Slot '+num+'?');
        if(okB){okB.textContent='Open';okB.style.display='';}
      }
    };
    const confirmSelected=()=>{
      if(typeof __askClose!=='function')return;
      if(selectedTarget==='new')__askClose('__new_slot__');
      else if(selectedTarget===i)__askClose('__replace__');
      else __askClose('__slot__:'+selectedTarget);
    };
    for(let k=0;k<visCount;k++){
      const occ=!!(slots[k]&&slots[k].url);
      const btn=document.createElement('button');
      btn.type='button';
      btn.className='replace-slot-btn'+(occ?' is-occ':' is-free')+(k===i?' is-current':'');
      btn.dataset.slot=String(k);
      btn.setAttribute('data-no-action-icon','');
      btn.textContent='Slot '+(k+1)+(occ?'':' · Empty');
      btn.title=occ?('Select occupied Slot '+(k+1)+': '+slotDisplayLabel(k)):('Select empty Slot '+(k+1));
      btn.addEventListener('click',()=>syncSelected(k));
      btn.addEventListener('dblclick',()=>{syncSelected(k);confirmSelected();});
      slotBtns.push(btn);
      slotRow.appendChild(btn);
    }
    if(Number.isInteger(freeNewSlot)){
      const nb=document.createElement('button');
      nb.type='button';
      nb.className='replace-slot-btn is-new';
      nb.dataset.slot='new';
      nb.setAttribute('data-no-action-icon','');
      nb.textContent='+ New slot';
      nb.title='All visible slots are occupied — expand layout and open in Slot '+(freeNewSlot+1);
      nb.addEventListener('click',()=>syncSelected('new'));
      nb.addEventListener('dblclick',()=>{syncSelected('new');confirmSelected();});
      slotBtns.push(nb);
      slotRow.appendChild(nb);
    } else if (allOccupied) {
      const fullNote=document.createElement('span');
      fullNote.className='replace-slot-full';
      fullNote.textContent='All '+maxSlots+' slots are occupied';
      slotRow.appendChild(fullNote);
    }
    slotWrap.append(slotLbl,slotRow);
    cards.append(currentSlotCardHost,incomingCard,slotWrap);
    syncSelected(i);
    if(hint){hint.replaceChildren(cards);hint.style.display='block';}
    setTimeout(()=>{try{(altB||alt2B||okB)?.focus();} catch (_e) { deckDebugCatch('238-stream-continuity', _e); }},60);
    const raw=await promise;
    if(inp)inp.style.display='';
    if(okB){okB.textContent='OK';okB.style.display='';}
    if(altB){altB.style.display='none';altB.textContent='Add to queue';}
    if(alt2B){alt2B.style.display='none';alt2B.textContent='Add to library';}
    if(cards.isConnected)cards.remove();
    if(raw==='__alt__')return 'queue';
    if(raw==='__alt2__')return 'library';
    if(raw==='__new_slot__')return 'new-slot';
    if(typeof raw==='string'&&raw.indexOf('__slot__:')===0){
      const idx=parseInt(raw.slice(9),10);
      if(Number.isInteger(idx)&&idx>=0&&idx<maxSlots)return 'slot:'+idx;
      return 'cancel';
    }
    if(raw!==null){
      if(selectedTarget==='new')return 'new-slot';
      if(selectedTarget!==i)return 'slot:'+selectedTarget;
      if(slots[i]!==owner)return 'cancel';
      return 'replace';
    }
    return 'cancel';
  }
  Object.assign(window.__deck25,{statusRefresh:()=>updateStatus(),confirmSlotReplace:(i,url,label)=>deckConfirmSlotReplace(i,url,label),confirmLocalSlotAction:(i,urls,labels)=>deckConfirmLocalSlotAction(i,urls,labels)});
