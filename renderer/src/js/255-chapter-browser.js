  // The nonmodal chapter panel follows the active slot. Preview decoders never
  // touch that slot's player, audio graph, pause state or saved preferences.
  let chapterBrowserState=null;
  const chapterModel=window.DeckChapterBrowserModel;
  function chapterElement(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;}
  function chapterButton(text,run,id){const b=chapterElement('button','',text);b.type='button';if(id)b.id=id;const icon={'Show current':'focus','Retry previews':'image','Retry chapters':'refresh','Copy chapters':'copy','Close':'x'}[text];if(icon)b.dataset.actionIcon=icon;const action={'Show current':'current','Retry previews':'previews','Retry chapters':'chapters','Copy chapters':'copy','Close':'close'}[text];if(action)b.dataset.cpAction=action;b.addEventListener('click',run);return b;}
  function chapterVideoId(owner){return owner?sbYtId(owner.url,owner.parsed):null;}
  function chapterStripFor(i){const strip=document.querySelector('.screen-frame[data-slot="'+i+'"] .deck-chapters'),owner=slots[i],vid=chapterVideoId(owner);return strip&&(vid?strip.dataset.vid===vid:strip.dataset.mediaUrl===owner?.url)?strip:null;}
  function chapterInputFor(i,details){
    const owner=slots[i],strip=chapterStripFor(i),media=pbMedia(i)||screens[i]?.querySelector('video.nv-main'),info=owner?.url?deckVinfoGet(owner.url)||{}:{};
    const official=strip&&!strip.dataset.ai&&strip._chapters?.length?strip._chapters:details?.chapters?.length?details.chapters:info.chapters?.length?info.chapters:null;
    const ai=!official&&strip&&strip.dataset.ai&&strip._chapters?.length?strip._chapters:null;
    const native=!media?._chapterFiles&&media?._chapters?.length?media._chapters:null;
    return {input:official||ai||(strip?._chapters?.length?strip._chapters:null)||native,source:official?'Video chapters':ai||strip?.dataset.ai?'AI generated':native?'Media chapters':'Video chapters'};
  }
  function chapterBrowserOpenForSlot(i=activeSlot){
    const owner=slots[i],strip=chapterStripFor(i);
    const selected=chapterInputFor(i),chapters=selected.input||[];
    const info={...(owner?.url?deckVinfoGet(owner.url)||{}:{}),...strip?._chapterMeta};
    return deckChapterBrowserOpen(info.title||owner?.label||'Chapters',chapters,i,{metadata:strip?._chapterMeta,source:selected.source,fetch:!!chapterVideoId(owner),follow:true});
  }
  function chapterNativeDecoder(state){
    return deckPreviewMediaDecoder(state.media,{blobUrl:state.owner?.parsed?.blobUrl,current:state.current});
  }
  function deckChapterBrowserOpen(title,chapters,i=activeSlot,options={}){
    chapterBrowserState?.close({replacement:true});
    document.dispatchEvent(new Event('deck-hide-tooltip'));
    let owner=slots[i],url=owner?.url||'',vid=chapterVideoId(owner),media=pbMedia(i)||screens[i]?.querySelector('video.nv-main'),info=url?deckVinfoGet(url)||{}:{};
    const opener=document.activeElement;
    const bd=document.createElement('div');bd.id='chaptersModal';bd.className='chapter-panel open';
    bd.innerHTML='<div class="modal cp-modal" role="dialog" aria-modal="false" aria-labelledby="chaptersHeading"><div class="cp-header"><h2 id="chaptersHeading">Chapters</h2><p class="cp-video-title"></p><p class="cp-video-meta"></p><div class="cp-toolbar"><input id="chaptersSearch" type="search" aria-label="Search chapters" placeholder="Search chapters or timestamps..."><span class="cp-count" aria-live="polite"></span></div></div><div class="cp-posters" role="group" aria-label="Chapter posters"></div><ol class="cp-list" aria-label="Video chapters"></ol><p class="cp-status" role="status" aria-live="polite"></p><div class="actions"></div></div>';
    document.body.append(bd);
    const state={bd,owner,url,vid,media,i,source:options.source||'Video chapters',rows:[],input:chapters,cache:new Map(),pending:new Set(),queue:[],running:0,generation:0,closed:false,stale:false,active:-1,decoder:null,storyboard:null,details:options.metadata||null,observer:null,posterObserver:null,fetching:false};chapterBrowserState=state;
    let stripFrame=null;
    function syncStripVisibility(){
      const next=state.closed?null:frames[state.i];
      if(stripFrame!==next){stripFrame?.classList.remove('chapter-browser-open');stripFrame=next;}
      if(stripFrame&&!stripFrame.classList.contains('chapter-browser-open'))stripFrame.classList.add('chapter-browser-open');
    }
    syncStripVisibility();
    const list=bd.querySelector('.cp-list'),posters=bd.querySelector('.cp-posters'),search=bd.querySelector('#chaptersSearch'),status=bd.querySelector('.cp-status'),count=bd.querySelector('.cp-count'),meta=bd.querySelector('.cp-video-meta'),videoTitle=bd.querySelector('.cp-video-title'),actions=bd.querySelector('.actions');
    search.autocomplete='off';search.spellcheck=false;search.setAttribute('data-no-tooltip','');search.focus({preventScroll:true});videoTitle.textContent=title||info.title||owner?.label||'Slot '+(i+1);
    const isLive=()=>state.details?.live===true||info.live===true||(url&&deckVinfoGet(url)?.live===true)||(vid&&deckLVMaybeLive(url))||owner?.isLive===true||['twitch','kick','youtube-channel','dgg'].includes(owner?.parsed?.kind);
    const duration=()=>{if(isLive())return null;if(state.stale)return state.duration||null;const value=pbPos(i)?.dur||owner?.ytDur||info.durSec||state.details?.durSec||media?.duration;if(Number.isFinite(value)&&value>0)state.duration=value;return state.duration||null;};
    state.current=()=>!state.closed&&bd.isConnected&&bd.classList.contains('open')&&slots[i]===owner&&(owner?.url||'')===url&&chapterVideoId(owner)===vid;
    const stopPreviews=()=>{state.queue.length=0;state.pending.clear();state.generation++;state.observer?.disconnect();state.posterObserver?.disconnect();state.decoder?.close();state.decoder=null;};
    const dispose=()=>{if(state.closed)return;state.closed=true;syncStripVisibility();stopPreviews();clearInterval(state.timer);removals.disconnect();DeckWindowedList.restore(list);state.cache.clear();if(chapterBrowserState===state)chapterBrowserState=null;};
    state.close=()=>{const held=bd.contains(document.activeElement);bd.remove();dispose();if(held&&opener?.isConnected&&(!uaTopDialog()||uaTopDialog().contains(opener)))opener.focus({preventScroll:true});};
    const removals=new MutationObserver(()=>{if(!bd.isConnected||!bd.classList.contains('open'))dispose();});
    removals.observe(document.body,{childList:true,subtree:false});
    removals.observe(bd,{attributes:true,attributeFilter:['class']});
    const showCurrent=chapterButton('Show current',()=>{update();if(state.active<0){status.textContent='The player has not reported a chapter position yet.';return;}const t=state.rows[state.active].t;if(search.value&&!chapterModel.matches(state.rows[state.active],search.value)){search.value='';render();}const row=state.buttons.get(t);if(row){if(!row.isConnected)DeckWindowedList.restore(list);const rect=row.getBoundingClientRect(),bounds=list.getBoundingClientRect();list.scrollTop+=rect.top-bounds.top-(bounds.height-rect.height)/2;row.focus({preventScroll:true});requestAnimationFrame(()=>{if(state.current())DeckWindowedList.mount(list,{threshold:160});});}});
    const retry=chapterButton('Retry previews',()=>{state.generation++;state.queue.length=0;state.pending.clear();state.storyboard=null;state.forceStoryboard=true;state.decoder?.close();state.decoder=null;for(const row of state.buttons.values())if(['unavailable','loading'].includes(row.dataset.preview)){delete row.dataset.preview;row.querySelector('.cp-preview img')?.remove();row.querySelector('.cp-preview-label').textContent='Timestamp preview';if(row._poster){delete row._poster.dataset.preview;row._poster.querySelector('.cp-poster-img img')?.remove();state.posterObserver?.observe(row._poster);}state.observer?.observe(row);}if(!state.observer)loadVisible();});retry.disabled=true;
    const reload=chapterButton('Retry chapters',()=>fetchDetails());reload.hidden=true;
    const copy=chapterButton('Copy chapters',async()=>{try{await navigator.clipboard.writeText(state.rows.map(c=>fmtTime(c.t)+' - '+c.title).join('\n'));if(!state.closed)status.textContent='Copied '+state.rows.length+' chapters.';}catch(_){if(!state.closed)status.textContent='Could not copy chapters. Try again.';}},'chaptersCopy');
    const x=chapterButton('\u00d7',()=>state.close());x.className='modal-x';x.setAttribute('aria-label','Close chapters');bd.querySelector('.cp-header').append(x);
    bd.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();state.close();}});
    actions.append(showCurrent,retry,reload,copy,chapterButton('Close',()=>state.close(),'chaptersClose'));
    function markStale(){if(!state.closed)bindTarget();}
    function bindTarget(){
      const next=activeSlot>=0&&activeSlot<slots.length?activeSlot:i;
      i=next;owner=slots[i];url=owner?.url||'';vid=chapterVideoId(owner);media=pbMedia(i)||screens[i]?.querySelector('video.nv-main');info=url?deckVinfoGet(url)||{}:{};
      stopPreviews();state.binding=(state.binding||0)+1;state.pool={running:0};state.cache.clear();state.storyboard=null;state.forceStoryboard=false;state.details=null;state.duration=null;state.fetching=false;state.live=null;state.seekUntil=0;state.stale=false;
      Object.assign(state,{owner,url,vid,media,i});search.value='';list.scrollTop=0;status.textContent='';reload.hidden=true;reload.disabled=false;retry.disabled=true;videoTitle.textContent=info.title||owner?.label||'Slot '+(i+1);
      syncStripVisibility();
      const strip=chapterStripFor(i);
      state.details=strip?._chapterMeta||null;const selected=chapterInputFor(i,state.details);state.source=selected.source;
      install(isLive()?[]:selected.input||[]);
      if(!url)status.textContent='Load a video to browse its chapters. This panel will follow it.';
      else if(isLive())status.textContent='Live stream: chapters and timestamp previews are unavailable. This panel will follow the next video.';
      else if(vid)fetchDetails();
    }
    function update(){
      if(state.closed)return;if(!state.current()){markStale();return;}if(document.hidden&&!state.detached)return;
      const pos=state.seekUntil>Date.now()?state.seekTime:pbPos(i)?.t??deckChapterPos(i),active=chapterModel.active(state.rows,pos);
      if(active===state.active)return;
      for(const index of [state.active,active]){const chapter=state.rows[index],b=chapter&&state.buttons?.get(chapter.t);if(!b)continue;const selected=index===active;b.classList.toggle('on',selected);if(selected)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');}
      state.active=active;
      posters.querySelectorAll('.cp-poster').forEach(el=>el.classList.toggle('on',Number(el.dataset.t)===(state.rows[active]?.t)));
    }
    async function preview(chapter){
      if(vid){
        state.storyboard||=deckPreviewStoryboard(vid,!!state.forceStoryboard,!!owner?.private);
        const sb=await state.storyboard;if(!state.current()||!sb)return null;
        return deckPreviewYoutubeFrame(sb,chapter.t,160);
      }
      state.decoder||=chapterNativeDecoder(state);return state.decoder?await state.decoder.frame(chapter.t):null;
    }
    function buttonAlive(button){return !!(button&&(button.isConnected||(state.detached&&state.buttons?.get(Number(button.dataset.t))===button)));}
    function applyPreview(button,data){
      const box=button.querySelector('.cp-preview'),label=box.querySelector('.cp-preview-label');
      if(!data){button.dataset.preview='unavailable';label.textContent='Preview unavailable';retry.disabled=state.stale;if(state.detached)state.publish?.();return;}
      const img=document.createElement('img');img.alt='';img.decoding='async';img.draggable=false;
      if(data.cols){img.className='cp-sprite';img.style.width=data.cols*100+'%';img.style.height=data.rows*100+'%';img.style.transform='translate('+(-data.x/data.cols*100)+'%,'+(-data.y/data.rows*100)+'%)';}
      const failed=()=>{if(box.querySelector('img')!==img)return;img.remove();state.cache.delete(Number(button.dataset.t));if(buttonAlive(button)&&state.current()){if(vid&&!button.dataset.previewRetried){button.dataset.previewRetried='1';state.storyboard=null;state.forceStoryboard=true;delete button.dataset.preview;if(button._poster){delete button._poster.dataset.preview;button._poster.querySelector('.cp-poster-img img')?.remove();}queuePreview(button,button._poster||null);}else{applyPreview(button,null);if(button._poster)paintPoster(button._poster,null);}}};
      img.addEventListener('error',failed,{once:true});img.addEventListener('load',()=>{if(buttonAlive(button)&&state.current()&&box.querySelector('img')===img){button.dataset.preview='ready';label.textContent=data.time===null?'Timestamp preview':'Preview near '+fmtTime(data.time);button.dataset.previewTime=data.time===null?'':String(data.time);if(state.detached)state.publish?.();}},{once:true});
      box.querySelector('img')?.remove();box.prepend(img);img.src=data.src;
      if(state.detached)state.publish?.();
    }
    function paintPoster(btn,data){
      const box=btn.querySelector('.cp-poster-img');if(!box)return;
      if(!data){btn.dataset.preview='unavailable';return;}
      const img=document.createElement('img');img.alt='';img.decoding='async';img.draggable=false;
      if(data.cols){img.className='cp-sprite';img.style.width=data.cols*100+'%';img.style.height=data.rows*100+'%';img.style.transform='translate('+(-data.x/data.cols*100)+'%,'+(-data.y/data.rows*100)+'%)';}
      img.addEventListener('error',()=>{if(box.querySelector('img')===img){img.remove();btn.dataset.preview='unavailable';}},{once:true});
      img.addEventListener('load',()=>{if(box.querySelector('img')===img)btn.dataset.preview='ready';},{once:true});
      box.querySelector('img')?.remove();box.prepend(img);img.src=data.src;
    }
    function queuePreview(button,poster){
      const p=poster||button?._poster||null;
      const t=Number(button.dataset.t);if(state.closed||state.stale||button.hidden||button.dataset.preview||state.pending.has(t))return;
      state.observer?.unobserve(button);if(p)state.posterObserver?.unobserve(p);const hit=state.cache.get(t);if(hit){applyPreview(button,hit);if(p)paintPoster(p,hit);return;}
      state.pending.add(t);button.dataset.preview='loading';if(p)p.dataset.preview='loading';state.queue.push({button,t,generation:state.generation,poster:p});pump();
    }
    state.queuePreviewForTime=t=>{const b=state.buttons?.get(Number(t));if(b)queuePreview(b,b._poster||null);};
    async function pump(){
      const pool=state.pool||(state.pool={running:0});
      if(pool.running>=(vid?2:1)||!state.queue.length||!state.current())return;
      const job=state.queue.shift();pool.running++;
      try{const chapter=state.rows.find(row=>row.t===job.t),data=chapter?await preview(chapter):null;if(job.generation===state.generation&&state.current()&&buttonAlive(job.button)){if(data){state.cache.set(job.t,data);while(state.cache.size>80)state.cache.delete(state.cache.keys().next().value);}applyPreview(job.button,data);if(job.poster)paintPoster(job.poster,data);}}
      catch(_){if(job.generation===state.generation&&state.current()&&buttonAlive(job.button)){applyPreview(job.button,null);if(job.poster)paintPoster(job.poster,null);}}
      finally{if(job.generation===state.generation)state.pending.delete(job.t);pool.running--;pump();}
      pump();
    }
    function loadVisible(){const bounds=list.getBoundingClientRect(),pBounds=posters.getBoundingClientRect();for(const b of state.buttons.values()){const r=b.getBoundingClientRect();if(r.bottom>=bounds.top-160&&r.top<=bounds.bottom+160){queuePreview(b,b._poster||null);continue;}if(b._poster&&pBounds.width>0){const pr=b._poster.getBoundingClientRect();if(pr.right>=pBounds.left-160&&pr.left<=pBounds.right+160)queuePreview(b,b._poster);}}}
    function render(){
      const top=list.scrollTop,held=document.activeElement?.closest('.cp-row')?.dataset.t;state.generation++;state.queue.length=0;state.pending.clear();state.observer?.disconnect();state.posterObserver?.disconnect();DeckWindowedList.restore(list);list.replaceChildren();state.buttons=new Map();state.active=-1;
      const rows=state.rows.filter(row=>chapterModel.matches(row,search.value));count.textContent=rows.length===state.rows.length?state.rows.length+' chapters':rows.length+' of '+state.rows.length+' chapters';
      posters.replaceChildren();const dur=duration();meta.textContent=['Slot '+(i+1),state.details?.channel||info.channel||'',state.source,dur?fmtTime(dur)+' total':''].filter(Boolean).join(' · ');copy.disabled=!state.rows.length;showCurrent.hidden=retry.hidden=!state.rows.length;showCurrent.disabled=!state.rows.length||state.stale;
      if(!rows.length){list.append(chapterElement('li','cp-empty',state.fetching?'Loading chapters…':state.rows.length?'No chapters match your search.':isLive()?'Live stream: chapters are not available.':!url?'Load a video to browse chapters.':'No chapters are available. The video may have no chapters or transcript; new chapters will appear here when ready.'));return;}
      for(const chapter of rows){const li=chapterElement('li','cp-item'),b=chapterElement('button','cp-row');b.type='button';b.dataset.t=String(chapter.t);b.setAttribute('data-no-tooltip','');b.setAttribute('data-no-action-icon','');b.disabled=state.stale;
        const picture=chapterElement('span','cp-preview');picture.setAttribute('aria-hidden','true');picture.append(chapterElement('span','cp-preview-time',fmtTime(chapter.t)),chapterElement('span','cp-preview-label','Timestamp preview'));
        const body=chapterElement('span','cp-copy'),eyebrow=chapterElement('span','cp-eyebrow'),current=chapterElement('span','cp-current','Current chapter');eyebrow.append(chapterElement('span','cp-index','Chapter '+String(chapter.index+1).padStart(2,'0')),current);
        body.append(eyebrow,chapterElement('span','cp-name',chapter.title),chapterElement('span','cp-timing',fmtTime(chapter.t)+(chapter.end===null?' · Length unavailable':' → '+fmtTime(chapter.end)+' · '+fmtTime(chapter.duration)+' long')));
        if(chapter.description)body.append(chapterElement('span','cp-description',chapter.description));if(chapter.tags.length)body.append(chapterElement('span','cp-tags',chapter.tags.join(' · ')));
        b.append(picture,body);b.setAttribute('aria-label','Jump to '+fmtTime(chapter.t)+': '+chapter.title);
        b.addEventListener('click',()=>{if(!state.current()){markStale();return;}try{const paused=pbPos(i)?.paused??owner?.userPaused;if(deckSeekSlot(i,chapter.t)===false){status.textContent='This player is not ready to seek. Try again after it loads.';return;}if(paused===true)dkSlotPlay(i,false);state.seekTime=chapter.t;state.seekUntil=Date.now()+900;deckChapterPaint(i,chapter.t,true);update();status.textContent='Jumped to '+fmtTime(chapter.t)+' · '+chapter.title;}catch(_){status.textContent='Could not seek this video. Try again when its player is ready.';}});
        li.append(b);list.append(li);state.buttons.set(chapter.t,b);
      }
      for(const chapter of rows){const rb=state.buttons.get(chapter.t);if(!rb)continue;const pb=chapterElement('button','cp-poster');pb.type='button';pb.dataset.t=String(chapter.t);pb.setAttribute('aria-label','Chapter poster at '+fmtTime(chapter.t)+': '+chapter.title);const im=chapterElement('span','cp-poster-img');im.append(chapterElement('span','cp-poster-time',fmtTime(chapter.t)));pb.append(im,chapterElement('span','cp-poster-name',chapter.title));pb.addEventListener('click',()=>state.buttons.get(chapter.t)?.click());rb._poster=pb;pb._rowBtn=rb;posters.append(pb);}
      if(typeof IntersectionObserver==='function'){
        state.observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)queuePreview(entry.target,entry.target._poster||null);},{root:list,rootMargin:'160px'});
        state.posterObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting&&entry.target._rowBtn)queuePreview(entry.target._rowBtn,entry.target);},{root:posters,rootMargin:'160px'});
        for(const b of state.buttons.values()){state.observer.observe(b);if(b._poster)state.posterObserver.observe(b._poster);}
      }else loadVisible();
      list.scrollTop=top;update();if(held)state.buttons.get(Number(held))?.focus({preventScroll:true});
      requestAnimationFrame(()=>{if(state.current())DeckWindowedList.mount(list,{threshold:160});});
    }
    function install(input){state.input=input;state.normalizedDuration=duration();state.rows=chapterModel.normalize(input,state.normalizedDuration);render();}
    async function fetchDetails(){
      if(state.fetching||!vid||!state.current()||isLive())return;const binding=state.binding;state.fetching=true;reload.hidden=true;status.textContent='Loading video chapters…';render();
      try{const details=await window.deck.ytVideoDetails(vid);if(!state.current()||binding!==state.binding)return;
        if(!details?.ok)throw Error(details?.error||'The video provider did not return chapters.');state.details=details;if(details.title)videoTitle.textContent=details.title;const selected=chapterInputFor(i,details);state.source=selected.source;install(isLive()?[]:selected.input||state.input||[]);status.textContent=details.limited?'The provider returned limited chapter details. Add a YouTube API key in Settings or retry later.':'';
      }catch(error){if(state.current()&&binding===state.binding){status.textContent=String(error.message||error).slice(0,500);reload.hidden=false;}}
      finally{if(binding===state.binding){state.fetching=false;if(state.current()&&!state.rows.length)render();}}
    }
    search.addEventListener('input',render);list.addEventListener('scroll',()=>{if(!state.observer)loadVisible();},{passive:true});posters.addEventListener('scroll',()=>{if(!state.posterObserver)loadVisible();},{passive:true});
    search.addEventListener('keydown',event=>{if(event.isComposing||event.ctrlKey||event.altKey||event.metaKey)return;if(event.key==='ArrowDown'||event.key==='Enter'){const first=state.buttons.values().next().value;if(!first)return;event.preventDefault();if(!first.isConnected)DeckWindowedList.restore(list);if(event.key==='Enter')first.click();else first.focus();}});
    list.addEventListener('keydown',event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key)||event.ctrlKey||event.altKey||event.metaKey)return;const rows=[...state.buttons.values()],index=rows.indexOf(document.activeElement);if(index<0)return;const next=event.key==='Home'?0:event.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,index+(event.key==='ArrowDown'?1:-1)));event.preventDefault();if(!rows[next].isConnected)DeckWindowedList.restore(list);rows[next].focus({preventScroll:true});const r=rows[next].getBoundingClientRect(),bounds=list.getBoundingClientRect();if(r.top<bounds.top)list.scrollTop+=r.top-bounds.top;else if(r.bottom>bounds.bottom)list.scrollTop+=r.bottom-bounds.bottom;requestAnimationFrame(()=>{if(state.current())DeckWindowedList.mount(list,{threshold:160});});});
    state.timer=setInterval(()=>{
      if(!bd.isConnected){dispose();return;}if(!state.current()||activeSlot!==i){bindTarget();return;}
      info=url?deckVinfoGet(url)||{}:{};const currentTitle=state.details?.title||info.title;if(currentTitle&&videoTitle.textContent!==currentTitle)videoTitle.textContent=currentTitle;
      const live=!!isLive();if(state.live!==live){const wasLive=state.live;state.live=live;if(live){stopPreviews();install([]);}else if(wasLive&&vid)fetchDetails();}
      if(options.follow!==false){const strip=chapterStripFor(i),selected=chapterInputFor(i,state.details),input=selected.input;if(input&&input!==state.input){state.source=selected.source;if(strip?._chapterMeta){state.details=strip._chapterMeta;if(state.details.title)videoTitle.textContent=state.details.title;}install(isLive()?[]:input);}}
      if(duration()!==state.normalizedDuration)install(state.input);
      update();
    },500);
    state.binding=0;install(chapters);if(!owner?.url||isLive())bindTarget();else if(options.fetch)fetchDetails();window.DeckChapterWindow?.attach(state);
    return bd;
  }
  fxCommand('Browse chapters…',()=>chapterBrowserOpenForSlot(),'chapters video popup timestamps thumbnail sections');
  Object.assign(window.__deck25,{chapterBrowserOpen:chapterBrowserOpenForSlot,chapterInputFor:(i,details)=>chapterInputFor(i==null?activeSlot:i,details),chapterBrowserInfo:()=>chapterBrowserState?{url:chapterBrowserState.url,slot:chapterBrowserState.i,rows:chapterBrowserState.rows.length,source:chapterBrowserState.source,live:chapterBrowserState.live,binding:chapterBrowserState.binding}:null,chapterBrowserSetNative:(i,chapters)=>{const video=pbMedia(i);if(video)dmSetChapters(video,chapters);return !!video;}});
