  // Shared History worker, windowed lists, startup and resource attribution.
  const PERF={features:new Map(),historyRequest:0,days:new Map(),historyMeta:'',longTasks:[],closed:false};
  const perfParked=new Map();
  let perfSettingsMounted=false;
  function perfUnparkSettings(){const parked=perfParked.get(settingsModal);if(parked){parked.replaceWith(settingsModal);perfParked.delete(settingsModal);}}
  function perfParkSettings(){if(perfSettingsMounted||!DeckPanelRuntime.panel||!settingsModal?.isConnected||settingsModal.classList.contains('open'))return;const marker=document.createComment('Settings mounted on demand');settingsModal.replaceWith(marker);perfParked.set(settingsModal,marker);}
  DeckStartup.beforeEnsure=perfUnparkSettings;DeckStartup.afterEnsure=perfParkSettings;
  if(DeckPanelRuntime.panel){
    settingsBtn.addEventListener('click',()=>{perfSettingsMounted=true;perfUnparkSettings();DeckStartup.all();perfUnparkSettings();},true);
    const bar=document.getElementById('panelBar');if(bar){const button=document.createElement('button');button.type='button';button.className='pb-btn';button.textContent='Settings';button.onclick=()=>settingsBtn.click();bar.append(button);}
    document.addEventListener('click',event=>{if(event.target.closest?.('#settingsBtn,[data-action="settings"]'))perfUnparkSettings();},true);
    const observer=new MutationObserver(()=>{if(settingsModal.classList.contains('open')){perfSettingsMounted=true;perfUnparkSettings();}else perfParkSettings();});observer.observe(settingsModal,{attributes:true,attributeFilter:['class']});window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
    DeckStartup.register('panel-shell',()=>{perfParkSettings();const panel=DeckPanelRuntime.panel,selectors=['.deck > header','#chatPanel','#players'];if(panel!=='library')selectors.push('#library');for(const selector of selectors){const element=document.querySelector(selector);if(element&&!element.contains(document.getElementById('panelBar'))){const marker=document.createComment('Unused panel region');element.replaceWith(marker);perfParked.set(element,marker);}}},Object.keys(DECK_PANELS));
  }
  function perfMeasure(name,run){const start=performance.now();try{return run();}finally{let row=PERF.features.get(name);if(!row){if(PERF.features.size>=80)PERF.features.delete(PERF.features.keys().next().value);PERF.features.set(name,row={name,calls:0,totalMs:0,maxMs:0,lastAt:0});}const ms=performance.now()-start;row.calls++;row.totalMs+=ms;row.maxMs=Math.max(row.maxMs,ms);row.lastAt=Date.now();}}
  try{const observer=new PerformanceObserver(list=>{for(const entry of list.getEntries())PERF.longTasks.push({at:Date.now(),ms:entry.duration});PERF.longTasks=PERF.longTasks.slice(-80);});observer.observe({type:'longtask',buffered:true});window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});} catch (_e) { deckDebugCatch('247-performance-workspace', _e); }
  let perfListFrame=0;
  function perfScanSoon(){if(perfListFrame||PERF.closed)return;perfListFrame=requestAnimationFrame(()=>{perfListFrame=0;DeckWindowedList.scan();});}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)perfScanSoon();});
  window.deck?.onBgState?.(state=>{if(state&&!state.hidden)perfScanSoon();});
  function perfRestore(scope){if(scope)DeckWindowedList.restoreWithin(scope);}
  // Outer wrappers restore the logical collection for existing decorators and
  // drag/group handlers, then window it after those handlers have settled.
  function perfListWrap(fn,name,getScope,gateName){
    const runFull = function(){const scope=getScope();perfRestore(scope);try{return perfMeasure(name,()=>fn.apply(this,arguments));}finally{perfScanSoon();}};
    return function(){
      const runB = () => (typeof window.__rkRunBypass==='function' ? window.__rkRunBypass(() => runFull.apply(this, arguments)) : runFull.apply(this, arguments));
      if(gateName && typeof window.__rkPreCheck==='function' && window.__rkPreCheck(gateName, runB)) return;
      return runB();
    };
  }
  renderFavorites=perfListWrap(renderFavorites,'Library rendering',()=>favChips,'favorites');
  renderWL=perfListWrap(renderWL,'Watch later rendering',()=>document.getElementById('wlList'),'wl');
  renderContinue=perfListWrap(renderContinue,'Continue rendering',()=>document.getElementById('continueList'),'continue');
  deckHook('renderQueue','247-windowed-queue',(next,args)=>{
    const runFull = () => { perfRestore(queueList); try { return perfMeasure('Queue rendering',()=>next(args)); } finally { perfScanSoon(); } };
    const runB = () => (typeof window.__rkRunBypass==='function' ? window.__rkRunBypass(runFull) : runFull());
    if (typeof window.__rkPreCheck==='function' && window.__rkPreCheck('queue', runB)) return;
    return runB();
  },{order:-2000000});
  const perfGroupApply=lgApply;
  lgApply=function(id,options){const L=LGRP.lists[id],box=L?.container();if(!box)return;const input=lgInput(id);if(input&&lgCurrent(input)){lgMaintain(input,options);return false;}perfRestore(box);try{return perfMeasure('List grouping',()=>perfGroupApply.call(this,id,options));}finally{perfScanSoon();}};
  // Native expanding details and preview dialogs can change row height.
  document.addEventListener('click',event=>{const summary=event.target.closest?.('summary');if(summary){const scope=summary.closest('.hist-stats')||summary.parentElement;perfRestore(scope);perfScanSoon();}},true);
  deckBodyObserve(records=>{if(records.some(record=>record.addedNodes.length&&!record.target.closest?.('[data-windowed="true"]')&&record.target.closest?.('.hist-stats,.deck-hover,.fav-preview,#deckFloatTip')))perfScanSoon();});
  document.addEventListener('deck-windowed-mounted',event=>{if(event.detail?.host?.closest('#favChips'))perfMeasure('Visible artwork',()=>deckFavAvatarDecorate());});

  async function perfHistoryInput(options,alive){
    const metaKey=(typeof deckStoreRev==='function'?deckStoreRev('deck_vinfo_v1')+':'+deckStoreRev('deck_favs_v1')+':'+(typeof favorites!=='undefined'&&favorites?favorites.length:0):JSON.stringify([deckVinfo,favorites]));
    const same=metaKey===PERF.historyMeta;if(!same){PERF.days.clear();PERF.historyMeta=metaKey;}
    const histRev=typeof deckHistRev==='number'?deckHistRev:-1;
    const input={options:{...options,now:options.now||new Date().setHours(12,0,0,0)},days:{},entries:{},paths:{},uploads:{},finished:{},ai:options.ai!=null?!!options.ai:hsAiMode(),aiLevel:options.aiLevel||localStorage.getItem('deck_hist_ai_level')||'subtopic'};
    const watchSnapshot=deckWatchSnapshot();let slice=performance.now();
    for(const day of Object.keys(deckHist.days||{}).sort()){
      if(!alive())return null;const raw=deckHist.days[day];
      let cached=PERF.days.get(day);
      if(!cached||cached.rawRef!==raw||(histRev>=0&&cached.histRev!==histRev)){
        const signature=JSON.stringify(raw);
        if(!cached||cached.signature!==signature){const entries=perfMeasure('History identity indexing',()=>hsEntries(day));cached={signature,entries,rawRef:raw,histRev};PERF.days.set(day,cached);}
        else{cached.rawRef=raw;cached.histRev=histRev;}
      }
      input.days[day]={byPlat:raw.byPlat,wallMs:raw.wallMs};input.entries[day]=cached.entries;
      for(const entry of cached.entries){const key=hsAiEntryKey(entry);if(input.ai&&key&&!Object.hasOwn(input.paths,key))input.paths[key]=hsAiPath(key,input.aiLevel);if(entry.url&&!Object.hasOwn(input.uploads,entry.url)){input.uploads[entry.url]=Number(deckVinfoGet(entry.url)?.pubMs)||0;input.finished[entry.url]=!!deckWatchInfo(entry.url,watchSnapshot)?.done;}}
      if(performance.now()-slice>6){await new Promise(resolve=>setTimeout(resolve,0));slice=performance.now();}
    }
    for(const day of PERF.days.keys())if(!Object.hasOwn(input.days,day))PERF.days.delete(day);
    while(PERF.days.size>400)PERF.days.delete(PERF.days.keys().next().value);
    return {input,watchSnapshot};
  }
  const perfHistoryPaint=hsRefresh;
  // hsRefresh remains the public dispatcher; only report construction waits.
  // A newer filter/close invalidates older results without clearing the view.
  hsRefresh=function(force){
    const pane=document.querySelector('#fxModal.history-stats-dialog .hist-stats');if(!pane)return;
    if(HSTAT.dragging||deckHistDrag){HSTAT.pending=true;return;}
    const request=++PERF.historyRequest,revision=HST.revision||0,alive=()=>!PERF.closed&&request===PERF.historyRequest&&pane.isConnected&&!!document.querySelector('#fxModal.history-stats-dialog.open');
    pane.setAttribute('aria-busy','true');
    const task=(async()=>{try{
      const prepared=await perfHistoryInput(hsOptions(),alive);if(!prepared||!alive())return;
      const result=window.deck?.historyCompute?await window.deck.historyCompute(prepared.input):{ok:true,model:DeckHistoryCore.model(prepared.input,prepared.input.options)};
      if(!alive())return;if(!result?.ok)throw Error(result?.error||'History processing failed');
      if((HST.revision||0)!==revision){hsRefresh(force);return;}
      Object.defineProperty(result.model,'watchSnapshot',{value:prepared.watchSnapshot,configurable:true});
      perfRestore(pane);perfMeasure('History report rendering',()=>perfHistoryPaint(force,result.model));perfScanSoon();
    }catch(error){if(alive()){const status=document.querySelector('#fxModal .hs-status');if(status){status.replaceChildren(document.createTextNode('History could not refresh. '));const retry=hsButton('Retry',()=>hsRefresh(true));status.append(retry);}deckWarn('history.background',error);}}
    finally{if(request===PERF.historyRequest&&pane.isConnected)pane.removeAttribute('aria-busy');}})();
    PERF.historyTask=task;return task;
  };
  Object.assign(window.__deck25,{historyStatsRefresh:hsRefresh,historyBackgroundIdle:async()=>{let task;do{task=PERF.historyTask;await task;}while(task!==PERF.historyTask);},historyBackgroundModel:()=>HSTAT.model,performanceState:()=>({startup:DeckStartup.stats(),lists:DeckWindowedList.stats(),features:[...PERF.features.values()].map(row=>({...row})),longTasks:PERF.longTasks.slice()})});
  const perfHistoryExport=hsExport;hsExport=async function(){await PERF.historyTask;const pane=document.getElementById('histStatsScroll');if(pane?.getAttribute('aria-busy')==='true')return;return perfHistoryExport.apply(this,arguments);};

  function perfResourcesOpen(){
    const old=document.getElementById('perfResources');if(old){old.querySelector('button')?.focus();return old;}
    const bd=msModal('perfResources','<h2>Resource activity</h2><p class="hint">Process CPU and memory come from OS readings; the memory basis is labelled. GPU-process CPU is not GPU utilization. Feature timings are elapsed time on this window’s UI thread, not separate CPU or memory measurements.</p><div class="perf-resource-body mem-body" tabindex="0" role="region" aria-label="Resource activity details" aria-live="off"></div><p class="perf-resource-status" role="status"></p><div class="actions"><button type="button" class="perf-refresh">Refresh</button><button type="button" class="perf-close">Close</button></div>','ms-modal mem-modal');
    const body=bd.querySelector('.perf-resource-body'),status=bd.querySelector('.perf-resource-status'),previous=new Map();let busy=false,stop=null;
    const close=()=>{stop?.();bd.remove();};bd.querySelector('.perf-close').onclick=close;
    const draw=async()=>{if(busy||!bd.isConnected||document.hidden||deckAppHidden)return;busy=true;try{
      const [snapshot,shared]=await Promise.all([window.deck.memSnapshot(),window.deck.sharedWorkStatus()]);if(!bd.isConnected)return;if(!snapshot?.ok)throw Error(snapshot?.error||'Process measurement unavailable');
      const fragment=document.createDocumentFragment(),node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
      fragment.append(node('h3','Windows, players and helper processes'));
      const table=document.createElement('table');table.className='dt-table';const header=document.createElement('tr');for(const text of ['Owner','Process CPU %','Process memory and basis','Change since previous sample'])header.append(node('th',text));const thead=document.createElement('thead');thead.append(header);table.append(thead);const tbody=document.createElement('tbody');
      for(const process of snapshot.procs.slice().sort((a,b)=>b.mb-a.mb)){
        const row=document.createElement('tr'),owners=process.owners||[],label=owners.map(owner=>owner.kind==='main'?'Main window':owner.kind==='frame'?'Embedded player':owner.title||owner.kind).filter(Boolean).join(' / ')||process.name||process.type;
        const identity=process.pid+':'+process.creationTime,reading=process.memory?.mb??null,prior=previous.get(identity),delta=reading==null||prior==null?null:reading-prior;previous.set(identity,reading);for(const text of [label,process.cpuAvailable===false?'Unavailable':process.cpu.toFixed(1),reading==null?'Unavailable':reading.toFixed(1)+' MB · '+rtBasis(process.memory.kind),delta==null?'First or unavailable sample':(delta>0?'+':'')+delta.toFixed(1)+' MB'])row.append(node('td',text));tbody.append(row);
      }
      for(const helper of snapshot.helpers||[]){const row=document.createElement('tr');for(const text of [helper.label||helper.kind||'Media helper','Unavailable',helper.memory?.mb==null?'Unavailable':helper.memory.mb.toFixed(1)+' MB · working set','Not sampled'])row.append(node('td',text));tbody.append(row);}table.append(tbody);fragment.append(table);
      for(const identity of previous.keys())if(!snapshot.procs.some(process=>process.pid+':'+process.creationTime===identity))previous.delete(identity);
      const metrics=window.__deck25.performanceState();fragment.append(node('h3','This window’s tracked work'));const list=document.createElement('ul');for(const feature of metrics.features.slice().sort((a,b)=>b.maxMs-a.maxMs).slice(0,12))list.append(node('li',feature.name+': '+feature.calls+' calls; '+feature.totalMs.toFixed(1)+' ms total; '+feature.maxMs.toFixed(1)+' ms longest'));if(!list.children.length)list.append(node('li','No tracked work in this window yet.'));fragment.append(list);
      fragment.append(node('p','Shared background service: '+(shared?.pending||0)+' reads pending; '+(shared?.workerJobs||0)+' History jobs; '+(shared?.hits||0)+' cache hits; '+(shared?.joined||0)+' duplicate reads joined.'));
      fragment.append(node('p','Large lists: '+metrics.lists.map(list=>(list.id||'List')+' '+list.mounted+' attached / '+list.total+' retained rows').join('; ')));
      fragment.append(node('p','UI tasks over 50 ms observed: '+metrics.longTasks.length+'. Uninstrumented tasks cannot be assigned to a feature reliably.'));
      const details=document.createElement('details');details.append(node('summary','Startup phases and optional tools'));const pre=document.createElement('pre');pre.textContent=metrics.startup.phases.map(phase=>phase.name+': '+phase.at.toFixed(1)+' ms').concat(metrics.startup.features.map(feature=>feature.id+': '+feature.state+(feature.state==='ready'?' ('+feature.ms.toFixed(1)+' ms)':''))).join('\n');details.append(pre);fragment.append(details);
      const expanded=body.querySelector('details')?.open;
      const swap=()=>{body.replaceChildren(fragment);details.open=!!expanded;status.textContent='Updated '+new Date(snapshot.at).toLocaleTimeString();};
      if(typeof deckKeepScroll==='function')deckKeepScroll(bd,swap);else swap();
    }catch(error){if(bd.isConnected)status.textContent=String(error.message||error);}finally{busy=false;}};
    bd.querySelector('.perf-refresh').onclick=draw;draw();stop=deckEvery(2000,()=>{if(!bd.isConnected){stop();return;}draw();},{label:'Resource activity'});return bd;
  }
  deckPaletteExtra.push({label:'Resource activity: windows, features and background jobs',run:perfResourcesOpen,hay:'performance cpu memory resources jobs startup slow heavy'});
  Object.assign(window.__deck25,{resourceActivityOpen:perfResourcesOpen});
  window.addEventListener('pagehide',()=>{PERF.closed=true;PERF.historyRequest++;PERF.days.clear();cancelAnimationFrame(perfListFrame);},{once:true});
  DeckStartup.mark('core-initialized');perfScanSoon();
