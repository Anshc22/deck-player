  // Shared collection mutation engine + inline bulk selection toolbar inside
  // Library group preview popovers. All actions run directly in place.
  const INSPECT={busy:false,pending:new Map(),undo:new Map(),undoBytes:0,handled:new Map(),closed:false};
  const diCanon=url=>String(deckCanonUrl(url)||url||'');
  function diRef(item){if(!item)return null;const url=String(item.url||'');if(url&&!parseUrl(url))return null;const raw=item.history||(Number.isFinite(item.ms)?item:null),history=raw?{ms:Math.max(0,Number(raw.ms)||0),first:Number(raw.first)||0,last:Number(raw.last)||0,channel:String(raw.channel||raw.channelName||''),type:String(raw.type||'')}:null;if(!url&&(!history||!item.key))return null;return {key:item.key||hsMediaKey(url)||diCanon(url),url,label:item.label||item.title||(url?deckBestLabel(url,''):item.key)||url,...(history?{history}:{})};}
  function diScope(element){if(element?.closest('#queueList,#queuePanel'))return 'queue';if(element?.closest('#favChips,#favReel'))return 'favorites';if(element?.closest('#wlList,#wlReel'))return 'watchlater';if(element?.closest('#chips,#reel'))return 'recent';if(element?.closest('.pl-items'))return 'playlist:'+String(deckPlWin?.name||'');if(element?.closest('#histStatsScroll,#histSearchModal'))return 'history';return '';}
  const diScopeName=scope=>({queue:'Media library',favorites:'Favorites',watchlater:'Watch Later',recent:'Recent',history:'History'}[scope]||String(scope||'Related content').replace(/^playlist:/,'Playlist: '));
  function diSource(element){
    const scope=diScope(element),head=element?.closest('.lg-head');
    const favorite=element?.closest('.fav-group-label');if(favorite){const items=DeckWindowedList.query(favorite.parentElement,'.chip[data-url]').map(DeckLibraryWorkflows.itemOf).map(diRef).filter(Boolean);return {id:'favorites-group:'+favorite.dataset.lgKey,label:favorite.dataset.lgKey||'Favorites group',scope:'favorites',items,group:{favorite:favorite.dataset.lgKey}};}
    if(head){const items=(window.DeckPreviewTools?.items(head)||head._lgItems?.map(el=>DeckLibraryWorkflows.itemOf(el))||[]).map(diRef).filter(Boolean);return {id:'group:'+scope+':'+(head.dataset.lgKey||head.textContent),label:head.querySelector('.lg-name')?.textContent||'Group',scope,items,group:{scope,box:(DeckWindowedList.owner(head)||head.parentElement)?.id,key:head.dataset.lgKey}};}
    const historyGroup=element?.closest('.hist-channel,.hs-ai-branch');
    if(historyGroup&&!element.closest('.hs-stream')){const model=window.__deck25.historyBackgroundModel?.()||hsModel(hsOptions()),path=historyGroup.dataset.groupPath||(historyGroup._deckInspectPath?.length?JSON.stringify(historyGroup._deckInspectPath):null),channel=historyGroup.dataset.channel;let streams=historyGroup._deckInspectItems||[];if(!streams.length)for(const group of model.groups||[])if(channel?group.key===channel:path?DeckGroupRules.starts(group.path||[],JSON.parse(path)):false)streams.push(...group.streams.values());const items=streams.map(item=>diRef({...item,key:item.aiKey||item.key})).filter(Boolean);return {id:'history-group:'+(channel||path),label:historyGroup.querySelector(':scope > summary strong,.hs-channel-name')?.textContent||'History group',scope:'history',items,group:{history:channel||null,path:path?JSON.parse(path):null}};}
    const row=element?.closest('[data-group-key],[data-drag-url],[data-tip-url],.chip[data-url],.queue-item,.section-preview-row');if(!row)return null;
    const item=DeckLibraryWorkflows.itemOf(row),ref=diRef({...row._deckInspectItem,...item,key:row.dataset.groupKey||row._deckInspectItem?.key,label:item.label||row.querySelector('.section-preview-play,.hs-stream-copy strong')?.textContent});return ref?{id:'item:'+ref.key,label:ref.label,scope,items:[ref]}:null;
  }
  const diEditable=scope=>['queue','favorites','watchlater','recent'].includes(scope)||scope?.startsWith('playlist:');
  function diCollection(scope){let storageKey,value;const read=(key,fallback)=>JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback));if(scope==='queue'){storageKey=QUEUE_KEY;value=DeckLibraryData.queue(read(storageKey,{}));}else if(scope==='watchlater'){storageKey=WL_KEY;value=DeckLibraryData.items(read(storageKey,[]));}else if(scope==='favorites'){storageKey='deck_favorites_v1';value=DeckLibraryData.items(read(storageKey,[]));}else if(scope==='recent'){storageKey='deck_recent_v1';value=DeckLibraryData.items(read(storageKey,[]));}else if(scope.startsWith('playlist:')){storageKey=PL_KEY;value=DeckLibraryData.playlists(read(storageKey,{}));if(deckPlRuleOf(scope.slice(9)))throw Error('Smart playlists use a rule. Edit the rule to change their membership.');}else throw Error('Choose an editable collection.');return {storageKey,value};}
  function diInstall(scope,value){if(scope==='queue'){ytQueue=value.items;ytQueueIndex=value.index;saveQueue();renderQueue();}else if(scope==='watchlater'){watchLater=value;deckWLSave();renderWL();}else if(scope==='favorites'){favorites=value;saveFavorites();renderFavorites();renderChips();}else if(scope==='recent'){recent=value;saveRecent();renderChips();}else{deckPlaylists=value;deckPlChanged();}}
  function diMutate(command){
    if(command?.kind==='queue-move')return wuMoveCommit(command);
    if(!command||!['queue','watchlater','playlist','remove','undo'].includes(command.kind))throw Error('Unknown collection action.');
    if(command.kind==='undo'){const record=INSPECT.undo.get(command.token);if(!record)throw Error('That removal is no longer available to undo.');const current=diCollection(record.scope),playlist=record.scope.startsWith('playlist:'),leaf=playlist?current.value[record.scope.slice(9)]:current.value;if(JSON.stringify(leaf)!==record.after)throw Error('This collection changed after the removal. Undo was not applied.');const restored=playlist?{...current.value,[record.scope.slice(9)]:record.before}:record.before;localStorage.setItem(current.storageKey,JSON.stringify(restored));diInstall(record.scope,restored);if(record.scope==='queue')deckSmartFillAllowItems(record.removed||[]);INSPECT.undoBytes-=record.bytes;INSPECT.undo.delete(command.token);return {count:record.count};}
    const items=(Array.isArray(command.items)?command.items:[]).map(diRef).filter(Boolean);if(!items.length||items.length>50000)throw Error('Select media items first.');
    const scope=command.kind==='remove'?command.scope:command.kind==='playlist'?'playlist:'+String(command.name||'').trim().slice(0,60):command.kind;if(!diEditable(scope)||scope==='playlist:')throw Error('Choose a collection name.');
    const current=diCollection(scope),before=structuredClone(current.value),value=structuredClone(current.value),list=scope==='queue'?value.items:scope.startsWith('playlist:')?(value[scope.slice(9)]||(value[scope.slice(9)]=[])):value,keys=new Set(items.map(item=>diCanon(item.url)));let count=0,removed=[];
    if(command.kind==='remove'){const result=DeckInspection.remove(list,keys,{key:item=>diCanon(item.url),index:scope==='queue'?value.index:0});removed=result.removed.map(entry=>entry.item);count=removed.length;if(scope==='queue'){value.items=result.items;value.index=result.index;}else if(scope.startsWith('playlist:'))value[scope.slice(9)]=result.items;else value.splice(0,value.length,...result.items);}
    else{const present=new Set(list.map(item=>diCanon(item.url)));for(const item of items){if(present.has(diCanon(item.url)))continue;if(scope==='watchlater'&&list.length>=300)break;const normalized=deckPlNormalize(item);if(!normalized)continue;if(scope==='watchlater')list.unshift({...normalized,done:false});else list.push(normalized);present.add(diCanon(item.url));count++;}}
    if(!count)return {count:0};localStorage.setItem(current.storageKey,JSON.stringify(value));diInstall(scope,value);
    if(scope==='queue'){if(command.kind==='remove')deckSmartFillExcludeItems(removed,{aiMemory:true});else deckSmartFillAllowItems(items.map(item=>item.url));}
    const result={count};if(command.kind==='remove'){const token=crypto.randomUUID();const playlist=scope.startsWith('playlist:'),snapshot=playlist?before[scope.slice(9)]:before,after=JSON.stringify(playlist?diCollection(scope).value[scope.slice(9)]:diCollection(scope).value),bytes=(JSON.stringify(snapshot).length+after.length)*2;INSPECT.undo.set(token,{scope,before:snapshot,after,count,bytes,removed:removed.map(item=>item.url)});INSPECT.undoBytes+=bytes;while(INSPECT.undo.size>8||INSPECT.undoBytes>8*1024*1024&&INSPECT.undo.size>1){const oldest=INSPECT.undo.keys().next().value;INSPECT.undoBytes-=INSPECT.undo.get(oldest).bytes;INSPECT.undo.delete(oldest);}result.token=token;}return result;
  }
  const diChannel=typeof BroadcastChannel==='function'?new BroadcastChannel('deck-inspector-actions'):null;
  const diMain=()=>!deckSecondaryAll()&&!deckWorkspacePlaybackWindow();
  if(diChannel)diChannel.onmessage=async event=>{const message=event.data;if(message?.type==='result'){const pending=INSPECT.pending.get(message.id);if(pending){clearTimeout(pending.timer);INSPECT.pending.delete(message.id);message.error?pending.reject(Error(message.error)):pending.resolve(message.result);}return;}if(message?.type!=='request'||!diMain()||typeof message.id!=='string')return;let result=INSPECT.handled.get(message.id);if(!result){result=Promise.resolve().then(()=>diMutate(message.command)).then(result=>({result}),error=>({error:error.message}));INSPECT.handled.set(message.id,result);while(INSPECT.handled.size>100)INSPECT.handled.delete(INSPECT.handled.keys().next().value);}diChannel.postMessage({type:'result',id:message.id,...await result});};
  function diRun(command){if(diMain())return Promise.resolve().then(()=>diMutate(command));if(!diChannel)return Promise.reject(Error('Open the main Deck window to apply this action.'));const id=crypto.randomUUID();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{INSPECT.pending.delete(id);reject(Error('The main Deck window did not respond. Keep this selection and retry.'));},10000);INSPECT.pending.set(id,{resolve,reject,timer});diChannel.postMessage({type:'request',id,command});});}
  document.addEventListener('contextmenu',event=>{const head=event.target.closest?.('.lg-head,.fav-group-label,.hist-channel > summary,.hs-ai-branch > summary');if(!head)return;event.preventDefault();event.stopImmediatePropagation();deckCtxClose();const menu=document.createElement('div');menu.className='deck-ctx-menu';deckCtxEl=menu;document.body.append(menu);wuGroupMenu(menu,head);if(!menu.childElementCount){menu.remove();deckCtxEl=null;return;}palCtxPlace(menu,event.clientX,event.clientY);},true);
  async function diBulkAction(tip,kind){
    if(INSPECT.busy)return;
    const current=tip?._diBulk;if(!current)return;
    const items=current.items.filter(item=>current.selected.has(item.key)&&item.url);
    if(!items.length)return;
    let name;
    if(kind==='playlist'){name=await askText('Add selected to playlist','','Existing playlist name, or a new name.');if(!name?.trim())return;}
    if(kind==='remove'&&!await deckConfirm('Remove selected from '+diScopeName(current.scope)+'?',items.length+' selected media items will be removed from this collection. Their files, History and other memberships are kept.','Remove selected'))return;
    const bar=tip.querySelector('.di-preview-bulk');
    INSPECT.busy=true;
    if(bar){bar.setAttribute('aria-busy','true');for(const b of bar.querySelectorAll('button'))b.disabled=true;}
    try{
      const result=await diRun({kind,scope:current.scope,items,name});
      if(kind==='remove'){
        const removedKeys=new Set(items.map(it=>it.key));
        const removedUrls=new Set(items.map(it=>diCanon(it.url)));
        current.items=current.items.filter(it=>!removedKeys.has(it.key));
        for(const k of removedKeys)current.selected.delete(k);
        current.range?.reset();
        const list=tip.querySelector('.section-preview-items');
        if(list){
          for(const row of DeckWindowedList.children(list)){
            if(row.matches('.section-preview-row')&&(removedKeys.has(row.dataset.groupKey)||removedUrls.has(diCanon(row.dataset.url))))row.remove();
          }
        }
        const heading=tip.querySelector('.tip-h');
        if(heading&&current.label)heading.textContent=current.label+' \u00b7 '+current.items.length+' '+(current.items.length===1?'item':'items');
        if(result.token){
          deckToast('Removed '+result.count+' from '+diScopeName(current.scope)+'.','ok',{group:'library-bulk-remove',action:{label:'Undo',run:()=>diRun({kind:'undo',token:result.token}).catch(error=>deckToast(error.message,'error'))}});
        }else{
          deckToast('Removed '+result.count+' from '+diScopeName(current.scope)+'.','ok');
        }
      }else{
        const dest=kind==='playlist'?name.trim():'Media library';
        deckToast(result.count?('Added '+result.count+' of '+items.length+' items to '+dest+'.'):('Selected items are already in '+dest+'.'),result.count?'ok':'info');
      }
    }catch(error){
      deckToast(error.message||String(error),'error');
    }finally{
      INSPECT.busy=false;
      if(bar)bar.removeAttribute('aria-busy');
      if(tip?.isConnected&&tip.classList.contains('section-preview'))diTipBulk(tip._diBulkSource);
    }
  }
  function diTipBulk(source){
    const tip=document.querySelector('#deckFloatTip.section-preview'),list=tip?.querySelector('.section-preview-items');if(!tip||!list)return;
    const collection=source?.isConnected?diSource(source):tip._diBulk;if(!collection)return;
    let state=tip._diBulk;if(state?.id!==collection.id){state={...collection,selected:new Set(),range:DeckRangeSelection.create(),on:false};tip._diBulk=state;}else{state.items=collection.items;state.selected=DeckInspection.selection(state.items,state.selected);if(!state.range)state.range=DeckRangeSelection.create();}
    let bar=tip.querySelector('.di-preview-bulk');if(!bar){bar=document.createElement('div');bar.className='di-preview-bulk';bar.innerHTML='<div class="di-preview-top"><button type="button" class="di-preview-select" data-keep-action-label="">Select members</button><span class="di-preview-sel-tools" hidden><button type="button" class="di-preview-mini" data-preview-action="all" data-keep-action-label="">All</button><button type="button" class="di-preview-mini" data-preview-action="clear" data-keep-action-label="">Clear</button><span class="di-preview-count" role="status" aria-live="polite"></span></span></div><div class="di-preview-actions" hidden><button type="button" data-preview-action="queue" data-keep-action-label="">Media library</button><button type="button" data-preview-action="playlist" data-keep-action-label="">Playlist\u2026</button><button type="button" data-preview-action="remove" class="danger" data-keep-action-label="">Remove</button></div>';list.before(bar);
      bar.querySelector('.di-preview-select').onclick=()=>{tip._diBulk.on=!tip._diBulk.on;if(!tip._diBulk.on)tip._diBulk.range?.reset();diTipBulk(tip._diBulkSource||source);};
      bar.onclick=event=>{const kind=event.target.closest('[data-preview-action]')?.dataset.previewAction;if(!kind||INSPECT.busy)return;const current=tip._diBulk;if(kind==='all'){current.items.forEach(item=>current.selected.add(item.key));current.range?.reset();diTipBulk(tip._diBulkSource||source);return;}if(kind==='clear'){current.selected.clear();current.range?.reset();diTipBulk(tip._diBulkSource||source);return;}diBulkAction(tip,kind);};
      list.addEventListener('click',event=>{const box=event.target.closest('[data-preview-select]');if(!box)return;const current=tip._diBulk;if(!current.range)current.range=DeckRangeSelection.create();current.selected=current.range.apply(current.items.map(item=>item.key),current.selected,box.dataset.previewSelect,box.checked,event.shiftKey).selected;diTipBulk(tip._diBulkSource||source);},true);
    }
    const selBtn=bar.querySelector('.di-preview-select'),selTools=bar.querySelector('.di-preview-sel-tools'),actions=bar.querySelector('.di-preview-actions'),selCount=state.selected.size,total=state.items.length;
    selBtn.textContent=state.on?'Done':'Select members';
    selBtn.setAttribute('aria-expanded',String(state.on));selBtn.disabled=INSPECT.busy;
    selTools.hidden=!state.on;actions.hidden=!state.on;
    bar.querySelector('.di-preview-count').textContent=selCount+' selected';
    const allBtn=bar.querySelector('[data-preview-action=all]'),clearBtn=bar.querySelector('[data-preview-action=clear]');
    if(allBtn)allBtn.disabled=INSPECT.busy||!total||selCount>=total;
    if(clearBtn)clearBtn.disabled=INSPECT.busy||!selCount;
    for(const button of actions.querySelectorAll('[data-preview-action]'))button.disabled=INSPECT.busy||!selCount;
    const removeBtn=actions.querySelector('[data-preview-action=remove]');if(removeBtn)removeBtn.hidden=!diEditable(state.scope);
    const known=new Map(state.items.map(item=>[item.url,item]));for(const row of DeckWindowedList.children(list)){if(!row.matches('.section-preview-row'))continue;const item=known.get(row.dataset.url);if(!item)continue;row.dataset.groupKey=item.key;let box=row.querySelector('[data-preview-select]');if(!box){box=document.createElement('input');box.type='checkbox';box.dataset.previewSelect=item.key;box.setAttribute('aria-label','Select '+item.label);row.prepend(box);}box.hidden=!state.on;box.checked=state.selected.has(item.key);}
    if(!tip._diBulkObserver){let frame=0;const observer=new MutationObserver(records=>{if(!records.some(record=>[...record.addedNodes].some(node=>node.nodeType===1&&node.matches('.section-preview-row')))||frame)return;frame=requestAnimationFrame(()=>{frame=0;if(tip.classList.contains('section-preview')&&tip.classList.contains('show'))diTipBulk(tip._diBulkSource);});});observer.observe(list,{childList:true});tip._diBulkObserver=observer;}
    if(source?.isConnected)tip._diBulkSource=source;
  }
  document.addEventListener('deck-tooltip-ready',event=>diTipBulk(event.detail.source));
  document.addEventListener('deck-windowed-mounted',event=>{if(event.detail?.host?.matches('#deckFloatTip .section-preview-items'))diTipBulk(document.getElementById('deckFloatTip')._diBulkSource);});
  document.addEventListener('dragstart',event=>{const row=event.target.closest?.('#deckFloatTip.show.section-preview [data-drag-url]');if(!row)return;const entry=document.getElementById('deckFloatTip')._diBulk;if(!entry)return;const item=entry.items.find(item=>item.key===row.dataset.groupKey)||entry.items.find(item=>item.url===row.dataset.dragUrl),items=entry.selected.has(item?.key)?entry.items.filter(item=>entry.selected.has(item.key)):[item];if(!item)return;const transfer=event.dataTransfer;transfer.effectAllowed='copy';transfer.setData('text/uri-list',items.map(item=>item.url).join('\r\n'));transfer.setData('text/plain',items.map(item=>item.url).join('\n'));transfer.setData('application/x-deck-url',item.url);transfer.setData('application/x-deck-category-items',JSON.stringify(items.map(item=>({key:item.key,url:item.url,title:item.label}))));event.stopImmediatePropagation();},true);
  Object.assign(window.__deck25,{inspectorRun:diRun});
  window.addEventListener('pagehide',()=>{INSPECT.closed=true;diChannel?.close();for(const pending of INSPECT.pending.values()){clearTimeout(pending.timer);pending.reject(Error('This window closed.'));}INSPECT.pending.clear();INSPECT.undo.clear();INSPECT.handled.clear();},{once:true});
