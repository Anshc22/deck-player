  const DW = { previews:new Map(), cancelled:new Map(), grid:'off', searchCache:new Map(), searchSeq:0, freezes:[], diag:null, diagTimer:0 };
  // Preview starts before the media ends. Cancellation is scoped to this slot
  // and this URL, and is cleared by the next navigation.
  function dwPreviewRemove(i) {frames[i]?.querySelector('.du-next')?.remove();DW.previews.delete(i);}
  function dwNextIndex(from) {const snapshot=deckWatchSnapshot();for(let i=from+1;i<ytQueue.length;i++){const it=ytQueue[i];if(!it?.url)continue;const kind=parseUrl(it.url)?.kind;if(!/^(twitch|kick|youtube-channel)$/.test(kind||'') && deckWatchInfo(it.url,snapshot)?.done)continue;return i;}return -1;}
  function dwPreviewTick() {
    if(!slots.some(Boolean)) {
      if(DW.previews.size) for(const i of [...DW.previews.keys()]) dwPreviewRemove(i);
      return;
    }
    const qi=dwNextIndex(ytQueueIndex);
    for(let i=0;i<layoutCount;i++) {
      const slot=slots[i],pos=slot&&pbPos(i);
      const current=ytQueue[ytQueueIndex],playingCurrent=current&&slot&&deckQueueItemMatchesSlot(current,slot);
      let next=playingCurrent&&queueAutoplay.checked&&qi>=0?ytQueue[qi]:null;
      if(!next && slot && (!queueAutoplay.checked||qi<0) && deckAutoNextEffective(i) && deckRelFor===i && Array.isArray(deckRelItems))next=deckRelVisibleItems(deckRelItems).find(r=>r?.url&&!r.info&&r.url!==slot.url&&!deckIsWatched(r.url)&&deckInQueue(r.url)<0);
      const left=pos&&Number(pos.dur||pos.duration||pos.el?.duration)-Number(pos.t||0);
      if(!slot || !next || !Number.isFinite(left) || left<=0 || left>8 || pos.paused || DW.cancelled.get(i)===slot.url || streamEndIsLive(i)) {dwPreviewRemove(i);continue;}
      let box=frames[i].querySelector('.du-next');
      if(!box || DW.previews.get(i)?.url!==next.url) {
        dwPreviewRemove(i);box=document.createElement('div');box.className='du-next';box.setAttribute('role','status');const text=document.createElement('span');box.appendChild(text);
        box.append(duButton('Cancel','Cancel autoplay for this item',() => {DW.cancelled.set(i,slot.url);deckAutoplayCancel(i);dwPreviewRemove(i);deckToast('Autoplay cancelled for this item.');}),duButton('Play now','Play next item now',() => {dwPreviewRemove(i);setActiveSlot(i);const at=ytQueue.findIndex(it=>it.url===next.url);if(at>=0)playQueueIndex(at);else loadUrl(next.url,i);}));frames[i].appendChild(box);DW.previews.set(i,{url:next.url});
      }
      const text=box.querySelector('span');const value='Up next · '+Math.ceil(left)+'s · '+(next.label||next.title||next.url);if(text.textContent!==value)text.textContent=value;
    }
  }
  const dwAutoplayNext=deckAutoplayNext;deckAutoplayNext=async function(i){if(DW.cancelled.get(i)===slots[i]?.url)return null;return dwAutoplayNext.apply(this,arguments);};
  // Stop native ended dispatch before legacy document/target handlers schedule
  // queue or folder advancement. Keep the completion and resume records.
  window.addEventListener('ended',e => {const i=Number(e.target.closest?.('.screen-frame')?.dataset.slot),s=slots[i];if(!s||DW.cancelled.get(i)!==s.url)return;e.stopPropagation();e.stopImmediatePropagation();deckWatchMarkDone(s.url,s.label);saveResumeForSlot(i,true);},true);
  deckHookAfter('loadUrl','210-clear-preview',(r,args) => {const i=Number.isFinite(args[1])?args[1]:activeSlot;DW.cancelled.delete(i);dwPreviewRemove(i);return r;},{order:deckWrapperOrder()});

  function dwQueueKey(it) {
    const p=parseUrl(it.url);if(!p)return String(it.url||'').trim().toLowerCase();
    if(p.kind==='youtube')return 'youtube:'+p.id;
    if(p.kind==='twitch-vod')return 'twitch-vod:'+(p.id||p.video);
    if(p.kind==='kick-vod')return 'kick-vod:'+(p.id||p.video||String(it.url).split('?')[0]);
    return deckCanonUrl(it.url);
  }
  function dwQueueSummary() {
    let seconds=0,unknown=0;const snapshot=deckWatchSnapshot();ytQueue.slice(Math.max(0,ytQueueIndex)).forEach((it,n) => {const vi=deckVinfoGet(it.url)||{},w=deckWatchInfo(it.url,snapshot)||{};const si=n===0?slots.findIndex(s => s&&deckQueueItemMatchesSlot(it,s)):-1,pos=si>=0?pbPos(si):null;const duration=Number(it.dur||it.duration||vi.durSec||vi.dur||vi.duration||w.dur||pos?.dur);if(!(duration>0) || si>=0&&streamEndIsLive(si) || liveStatus[it.url]==='on'){unknown++;return;}seconds+=Math.max(0,duration-(Number(pos?.t)||0));});return {seconds,unknown,count:Math.max(0,ytQueue.length-ytQueueIndex)};
  }
  function dwQueueClean() {
    const before=ytQueue.slice(),current=ytQueue[ytQueueIndex],seen=new Set();
    ytQueue=ytQueue.filter(it => {const key=dwQueueKey(it);if(seen.has(key))return false;seen.add(key);const kind=parseUrl(it.url)?.kind;return it===current || /^(twitch|kick|youtube-channel)$/.test(kind||'') || !deckWatchInfo(it.url)?.done;});
    ytQueueIndex=Math.max(0,ytQueue.indexOf(current));saveQueue();renderQueue();const removed=before.length-ytQueue.length;
    if(removed)deckToast(removed+' duplicate or finished item'+(removed===1?'':'s')+' removed','ok',{action:{label:'Undo',run:() => {ytQueue=before;ytQueueIndex=Math.max(0,ytQueue.indexOf(current));saveQueue();renderQueue();}}});return removed;
  }
  const dwSummary=document.createElement('div');dwSummary.className='du-queue-summary';dwSummary.append(duButton('Clean','Remove duplicate and finished queue items',dwQueueClean),duButton('Play 30m','Play the queue for 30 minutes',() => {deckSetSleep(30);if(ytQueue.length)playQueueIndex(ytQueueIndex);}));document.getElementById('queueList')?.before(dwSummary);
  // Existing mini mode keeps every visible slot alive. Dock its real window
  // instead of opening duplicate streams or moving media between documents.
  async function dwMiniDock(corner) {if(!window.deck?.toggleMiniPlayer)return false;await window.deck.toggleMiniPlayer({enabled:true,corner});await deckSyncMini();return DECK25.isMini;}
  function dwSmartGrid(mode) {
    const modes=['off','focus','live'];if(!modes.includes(mode))mode=modes[(modes.indexOf(DW.grid)+1)%modes.length];DW.grid=mode;
    if(mode==='off'){playersEl.classList.remove('du-smart-grid');frames.forEach(f => {f.style.removeProperty('--du-sg-area');f.style.removeProperty('grid-area');});playersEl.style.removeProperty('--du-sg-cols');playersEl.style.removeProperty('--du-sg-rows');playersEl.style.removeProperty('grid-template-columns');playersEl.style.removeProperty('grid-template-rows');applyLayout();autoLayoutApply();return mode;}
    // Keep Slot 1 in the primary cell (or the chosen live slot when Live mode
    // is toggled) so activating another slot never moves it into 1st place.
    let mainIdx = 0;
    if(mode==='live'){const live=slots.findIndex((s,i) => i<layoutCount&&s&&streamEndIsLive(i));if(live>=0)mainIdx=live;}
    const count=layoutCount;if(count<2)return mode;
    playersEl.classList.add('du-smart-grid');playersEl.classList.remove('lay-sidebar','lay-stack','focus-mode');
    playersEl.style.setProperty('--du-sg-cols','minmax(0,1fr) minmax(0,1fr)');playersEl.style.setProperty('--du-sg-rows','repeat('+Math.max(1,count-1)+',minmax(0,1fr))');
    let row=1;frames.forEach((f,i) => {if(i>=count){f.style.removeProperty('--du-sg-area');return;}f.style.setProperty('--du-sg-area',i===mainIdx?'1 / 1 / '+count+' / 2':row+++' / 2 / auto / 3');});return mode;
  }
  // Auto aspect layout yields to the user's selected smart grid.
  const dwAutoApply=autoLayoutApply;autoLayoutApply=function(){if(DW.grid!=='off')return false;return dwAutoApply.apply(this,arguments);};
  try {
    if (typeof DECK_SC !== 'undefined' && DECK_SC.defs && !DECK_SC.defs.some(x => x.id === 'smart-grid')) DECK_SC.defs.push({ id: 'smart-grid', label: 'Cycle smart grid layout', def: 'ctrl+alt+g', allowInInput: true });
    if (typeof deckRebuildShortcutIndex === 'function') deckRebuildShortcutIndex();
    try { deckRenderShortcutList(); } catch (_) {}
  } catch (e) { if (typeof deckWarn === 'function') deckWarn('210-discovery-diagnostics:smart-grid-def', e); }
  const __runDwSmart = deckRunAction;
  deckRunAction = function(id) { if (id === 'smart-grid') { dwSmartGrid(); return true; } return __runDwSmart.apply(this, arguments); };
  const dwMixer=document.getElementById('mixerPanel')?.querySelector('.q-head');if(dwMixer){const duck=duButton('Speech ducking','Toggle speech ducking',() => {apPut('deck_autoduck',duckOn()?'0':'1');apAudioTick();duck.setAttribute('aria-pressed',String(duckOn()));const cb=document.getElementById('mpDuck');if(cb)cb.checked=duckOn();});duck.setAttribute('aria-pressed',String(duckOn()));dwMixer.appendChild(duck);}

  // Unified live favorites include followed channels imported or followed in
  // Deck. Category grouping applies across platforms rather than per source.
  function dwLiveGroups() {const groups=new Map();liveGridTiles().forEach(tile => {const game=tile.game||'Other live';if(!groups.has(game))groups.set(game,[]);groups.get(game).push(tile);});return groups;}
  const dwLiveOpen=liveGridOpen;liveGridOpen=function(){const r=dwLiveOpen.apply(this,arguments),grid=document.getElementById('liveGrid');if(grid){grid.classList.add('du-live-groups');const groups=dwLiveGroups();grid.style.display='block';groups.forEach((tiles,name) => {const section=document.createElement('section'),title=document.createElement('h3'),cards=document.createElement('div');title.textContent=name+' · '+tiles.length;cards.className='live-grid';cards.style.cssText='display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,180px),180px));gap:8px';tiles.forEach(tile => {const b=Array.from(grid.querySelectorAll('.live-grid-tile')).find(el => el.dataset.url===tile.url);if(b)cards.appendChild(b);});section.append(title,cards);grid.appendChild(section);});}return r;};
  // Group bursts of go-live alerts by category while keeping each channel's
  // native notification and the existing deduplication gate intact.
  const dwNotice=deckChannelNotice,dwCategoryToasts=new Map();
  deckChannelNotice=function(url,item,message){
    const identity=dwNotice.apply(this,arguments),text=typeof message==='function'?message(identity.name):String(message||'');
    if(!/went live|is live|now live|live alert/i.test(text))return identity;
    const category=liveMeta[url]?.game||'Other live',now=Date.now();
    const toast=Array.from(document.getElementById('deckToasts')?.children||[]).find(el=>el._toastText===text&&el._toastChannelKey===deckCanonUrl(url));
    if(!toast)return identity;
    const prior=dwCategoryToasts.get(category);
    if(prior&&prior.toast.isConnected&&now-prior.at<800){
      prior.names.set(url,identity.name);prior.at=now;
      if(prior.names.size>1){
        if(toast!==prior.toast)toast.remove();
        const grouped=prior.toast;grouped._toastText=prior.names.size+' channels live · '+category;
        grouped._toastAvatarRequest='grouped';
        grouped.querySelector('.toast-tx').textContent=grouped._toastText;grouped.title=Array.from(prior.names.values()).join(', ');
        grouped.querySelectorAll('.toast-av,.toast-plat').forEach(el=>el.remove());
        if(!grouped.querySelector('.du-live-action')){const b=duButton('Live now','Show channels live in '+category,liveGridOpen);b.classList.add('du-live-action');grouped.appendChild(b);grouped.classList.add('has-act');}
        clearTimeout(grouped._toastT);grouped._toastT=setTimeout(()=>dismissToast(grouped),deckToastMs()*2);
      }
    }else dwCategoryToasts.set(category,{toast,at:now,names:new Map([[url,identity.name]])});
    if(dwCategoryToasts.size>30)dwCategoryToasts.delete(dwCategoryToasts.keys().next().value);
    return identity;
  };

  // Palette queries: type:history|library|transcript|chat, platform:twitch etc.
  function dwSearchQuery(raw) {let type='all',platform='';const q=String(raw||'').replace(/\btype:(history|library|transcript|chat|all)\b/gi,(_,v) => {type=v.toLowerCase();return '';}).replace(/\bplatform:([\w-]+)\b/gi,(_,v) => {platform=v.toLowerCase();return '';}).trim().toLowerCase();return {type,platform,q};}
  let dwLocalSnapshot = null, dwLocalSnapshotEpoch = -1;
  function deckPaletteSavedDataChanged() { dwLocalSnapshot = null; }
  window.addEventListener('storage', e => { if (!e.key || /^deck_(transcript|transcripts|fav|watch|hist|resume|wl|recent)/.test(e.key)) deckPaletteSavedDataChanged(); });
  function dwSearchSource(kind, collect) {
    if (!palette?.classList.contains('open')) return collect();
    if (!dwLocalSnapshot || dwLocalSnapshotEpoch !== deckPaletteCatalogEpoch) { dwLocalSnapshot = {}; dwLocalSnapshotEpoch = deckPaletteCatalogEpoch; }
    if (!Object.hasOwn(dwLocalSnapshot, kind)) dwLocalSnapshot[kind] = collect();
    return dwLocalSnapshot[kind];
  }
  function dwLocalSearch(raw) {
    const {type,platform,q}=dwSearchQuery(raw);if(q.length<2)return [];const found=[],seen=new Set();
    function add(kind,url,title,text,t) {if(!url || platform&&deckPlatOf(url)!==platform || !String(title+' '+text+' '+url).toLowerCase().includes(q))return;const key=kind+'|'+url+'|'+(t||0);if(seen.has(key))return;seen.add(key);found.push({kind,url,title:String(title||url),text:String(text||'').slice(0,180),t:Number(t)||0});}
    if(type==='all'||type==='library')dwSearchSource('library',libPool).forEach(r => add('library',r.url,r.title||r.label,r.channel||''));
    if(type==='all'||type==='history')dwSearchSource('history',() => Object.keys(deckHist.days||{}).sort().reverse().slice(0,365).flatMap(day => hsEntries(day).map(r => ({...r,day})))).forEach(r => add('history',r.url,r.title||r.name,r.day+' '+r.name));
    if(type==='all'||type==='transcript') {
      const transcripts = dwSearchSource('transcripts',() => quoteCachedVids().map(v => ({...v,title:quoteLabel(v.vid)})));
      outer: for (const v of transcripts) for (const s of v.segs) { if (found.length >= 100) break outer; if (String(s.text||'').toLowerCase().includes(q)) add('transcript','https://www.youtube.com/watch?v='+v.vid,v.title,s.text,s.t); }
    }
    return found.slice(0,30);
  }
  function dwSearchRun(hit) {
    if(hit.kind==='chat'){const bd=msModal('duChatSearchHit','<h2>Saved chat message</h2><p id="duChatQuote"></p><p id="duChatSource" class="hint"></p><div class="actions"><button type="button" id="duChatHitClose">Close</button></div>','ms-modal');bd.querySelector('#duChatQuote').textContent=hit.text;bd.querySelector('#duChatSource').textContent=hit.title;bd.querySelector('button').onclick=() => bd.remove();return;}
    loadUrl(hit.url+(hit.kind==='transcript'?'&t='+Math.floor(hit.t):''),activeSlot);
  }
  let dwSearchT=0, dwSearchWanted=''; const dwSearchPending = new Set();
  const dwBuildPalette=buildPaletteItems;buildPaletteItems=function(raw) {
    const query=dwSearchQuery(raw), filtered=/\b(?:type|platform):/i.test(String(raw));
    let r; if (filtered) paletteItems=[]; else r=dwBuildPalette.apply(this,arguments);
    const key=query.type+'|'+query.platform+'|'+query.q;
    if (dwSearchWanted !== key) { clearTimeout(dwSearchT); dwSearchWanted=key; DW.searchSeq++; }
    if(query.q.length<2 || /^[>@?=]|^slot:|^v:/i.test(String(raw).trim()) || !['all','library'].includes(gsParse(raw).scope)) return r;
    const local=dwLocalSearch(raw),cached=DW.searchCache.get(key),chat=cached&&Date.now()-cached.at<15000?cached.hits:[];
    const hits=local.concat(chat).slice(0,30).map(hit => ({label:hit.kind+' · '+hit.title+(hit.kind==='transcript'?' · '+fmtTime(hit.t):'')+(hit.text?' — '+hit.text:''),hay:query.q,url:hit.url,icon:hit.kind==='transcript'?'text':hit.kind==='chat'?'chat':hit.kind==='history'?'history':'library',__gs:'library',run:() => dwSearchRun(hit)}));
    // Keep the palette's own rows (icons, sections and keyboard order come
    // from them); saved-content matches join the list in the same row form.
    // Rebuilding every query as buttons dropped all but six commands and
    // turned the list into wrapping chips.
    if(hits.length || query.type!=='all') {
      const keep=paletteItems[paletteIndex]?.label;
      paletteItems=(!filtered?paletteItems.concat(hits.slice(0,6)):hits).slice(0,60);paletteIndex=Math.max(0,paletteItems.findIndex(x => x.label===keep));
      if (!deckPaletteCollecting) {
        paletteList.replaceChildren();
        paletteItems.forEach((it,i) => {const row=document.createElement('div');row.className='palette-item'+(i===paletteIndex?' active':'');row.textContent=it.label;row.addEventListener('click',() => {it.run();closePalette();});paletteList.appendChild(row);});
      }
    }
    if((query.type==='all'||query.type==='chat') && window.deck?.chatLogSearch && (!cached || Date.now()-cached.at>=15000) && !dwSearchPending.has(key)) {
      clearTimeout(dwSearchT);dwSearchT=setTimeout(async () => {
        if (!palette.classList.contains('open') || paletteInput.value !== raw) return;
        dwSearchPending.add(key);
        try {const result=await window.deck.chatLogSearch({q:query.q,platform:query.platform||undefined,days:60,limit:15});if(!result?.ok)throw new Error('Saved chat search failed');const hits=(result.rows||[]).map(row => ({kind:'chat',url:'',title:row.p+' · '+row.c+' · '+row.u+' · '+deckDateTime(new Date(row.t)),text:row.m}));DW.searchCache.set(key,{hits,at:Date.now()});}catch(e){DW.searchCache.set(key,{hits:[],at:Date.now(),failed:true});deckWarn('search.chatlogs',e);}finally{dwSearchPending.delete(key);if(DW.searchCache.size>20)DW.searchCache.delete(DW.searchCache.keys().next().value);const current=dwSearchQuery(paletteInput.value);if(palette.classList.contains('open') && current.type+'|'+current.platform+'|'+current.q===key)deckPaletteRefreshSoon(paletteInput.value);}
      },250);
    }
    return r;
  };
  if(typeof paletteInput!=='undefined'&&paletteInput){paletteInput.placeholder='Search commands, media or saved content…';paletteInput.setAttribute('aria-label','Search commands, library, history, transcripts and saved chat');}

  // Diagnostics sample only while open. Long-task entries cost no idle timer;
  // supported Chromium versions report actual main-thread stalls >=50 ms.
  try {new PerformanceObserver(list => {list.getEntries().forEach(e => DW.freezes.push({at:Date.now(),duration:Math.round(e.duration)}));DW.freezes=DW.freezes.slice(-100);}).observe({entryTypes:['longtask']});}catch(e){deckWarn('diagnostics.longtask',e);}
  async function dwDiagnosticsData(){const sample=await resSample();return {at:new Date().toISOString(),version:document.title,memory:sample?{totalMB:sample.total,main:sample.main,gpu:sample.gpu,slots:sample.rows.map(r => ({slot:r.slot+1,mb:r.mb,cpu:r.cpu}))}:null,longestFreezeMs:Math.max(0,...DW.freezes.map(e => e.duration)),recentFreezes:DW.freezes.slice(-12),warnings:__deck25.warnings().slice(-20),network:deckNetConn()};}
  // Readable breakdown; the full JSON stays behind "Copy report".
  function dwDiagPaint(box,data) {
    const sec=(title,rows) => {const s=document.createElement('section');const h=document.createElement('h3');h.textContent=title;s.appendChild(h);if(!rows.length){const p=document.createElement('p');p.className='du-diag-none';p.textContent='Nothing to show.';s.appendChild(p);}rows.forEach(([a,b,cls]) => {const r=document.createElement('div');r.className='du-diag-row'+(cls?' '+cls:'');const x=document.createElement('span');x.textContent=a;const y=document.createElement('b');y.textContent=b;r.append(x,y);s.appendChild(r);});return s;};
    const m=data.memory, cpu=v => (Number(v)||0).toFixed(1)+'% CPU';
    const procs=m?[['App (main process)',Math.round(m.main?.mb||0)+' MB · '+cpu(m.main?.cpu)],['Graphics',Math.round(m.gpu?.mb||0)+' MB · '+cpu(m.gpu?.cpu)]].concat(m.slots.map(r => {const s=slots[r.slot-1];return ['Slot '+r.slot+(s?' · '+String(s.label||'').slice(0,40):''),Math.round(r.mb)+' MB · '+cpu(r.cpu)];})):[];
    const ago=t => {const s=Math.max(0,Math.round((Date.now()-t)/1000));return s<60?s+'s ago':Math.round(s/60)+'m ago';};
    const freezes=data.recentFreezes.slice(-5).reverse().map(f => [ago(f.at),f.duration+' ms',f.duration>=200?'du-diag-bad':'']);
    const warns=data.warnings.slice().sort((a,b) => b.count-a.count).slice(0,8).map(w => [w.message.slice(0,110),'×'+w.count+' · '+w.tag.replace(/:.*/,'')]);
    box.replaceChildren(sec('Processes',procs),sec('Recent freezes (main thread ≥50 ms)',freezes),sec('Most frequent warnings',warns));
  }
  function dwDiagnosticsOpen() {
    const bd=msModal('duDiagnostics','<h2>Live diagnostics</h2><div class="du-diagnostics-grid"><article>Process memory<strong id="duDiagMemory">…</strong></article><article>Longest freeze<strong id="duDiagFreeze">…</strong></article><article>Recent warnings<strong id="duDiagWarnings">…</strong></article></div><div id="duDiagDetail" class="du-diag-detail">Reading…</div><div class="actions"><button type="button" id="duDiagCopy">Copy report</button><button type="button" id="duDiagClose">Close</button></div>','ms-modal du-diagnostics');
    DW.diagCancel?.();DW.diag=bd;let busy=false;
    const stop=() => {cancel();observer.disconnect();if(DW.diag===bd)DW.diag=null;};
    async function refresh(){if(!bd.isConnected)return;if(busy)return;busy=true;try{const data=await dwDiagnosticsData();if(!bd.isConnected)return;bd._report=data;bd.querySelector('#duDiagMemory').textContent=data.memory?Math.round(data.memory.totalMB)+' MB':'Unavailable';bd.querySelector('#duDiagFreeze').textContent=data.longestFreezeMs+' ms';bd.querySelector('#duDiagWarnings').textContent=data.warnings.reduce((n,w) => n+w.count,0);dwDiagPaint(bd.querySelector('#duDiagDetail'),data);}finally{busy=false;}}
    const cancel=deckEvery(2000,refresh,{when:()=>bd.isConnected&&!deckAppHidden});
    const observer=deckBodyObserve(()=>{if(!bd.isConnected)stop();},{subtree:false});DW.diagCancel=stop;
    bd.querySelector('#duDiagClose').onclick=() => {bd.remove();stop();};bd.querySelector('#duDiagCopy').onclick=async () => {if(!bd._report)await refresh();await navigator.clipboard.writeText(JSON.stringify(bd._report,null,2));deckToast('Diagnostics report copied.','ok');};refresh();return bd;
  }
  const dwDiagBtn=duButton('Live diagnostics…','Open live diagnostics',dwDiagnosticsOpen);dwDiagBtn.id='duDiagnosticsBtn';document.getElementById('deckErrorsBtn')?.after(dwDiagBtn);
  deckPaletteExtra.push({label:'Live diagnostics…',run:dwDiagnosticsOpen,hay:'memory freeze warnings logs report performance'}, {label:'Smart grid: cycle focus / live / off',run:() => dwSmartGrid(),hay:'layout live active smart grid'}, {label:'Clean smart queue (duplicates and finished)',run:dwQueueClean,hay:'queue deduplicate skip watched ended runtime'}, {label:'Play queue for 30 minutes',run:() => {deckSetSleep(30);if(ytQueue.length)playQueueIndex(ytQueueIndex);},hay:'queue duration sleep timer'}, ...['top-left','top-right','bottom-left','bottom-right'].map(corner => ({label:'Mini deck: dock '+corner,run:() => dwMiniDock(corner),hay:'multi slot mini player corner dock pip'})));
  deckEvery(500,dwPreviewTick,{when:() => !deckAppHidden&&!deckPipModePage()});
  Object.assign(window.__deck25,{smartQueueClean:dwQueueClean,smartQueueSummary:dwQueueSummary,smartQueueNext:dwNextIndex,upNextPreview:dwPreviewTick,smartGrid:dwSmartGrid,miniDock:dwMiniDock,unifiedSearch:dwLocalSearch,liveGroups:() => Array.from(dwLiveGroups()),liveDiagnosticsOpen:dwDiagnosticsOpen,liveDiagnosticsData:dwDiagnosticsData});
