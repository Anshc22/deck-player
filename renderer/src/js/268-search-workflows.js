  const SW_TRAIL='deck_search_trail_v2';
  const swTrail=()=>{const rows=fxRead(SW_TRAIL,[]);return Array.isArray(rows)?rows:[];};

  function fxRememberNav(hit){
    const bd=document.getElementById('fxUnifiedSearch');
    if(!bd){
      const started=Date.now();fxLegacyRememberNav(hit);const saved=fxRead('deck_search_back_v1',null);if(!saved||saved.at<started)return;
      if(saved.kind==='palette'){saved.scope=DC.scope;saved.identity=palIdentity(paletteItems[paletteIndex]);}
      if(saved.kind==='intelligence'){const host=document.getElementById('historyIntelligence');saved.hits=[...host.querySelectorAll('.intelligence-result')].map(row=>row._searchHit).filter(Boolean);saved.row=host._searchSelected||null;}
      saved.id=crypto.randomUUID();fxSave(SW_TRAIL,DeckWorkflowReview.trailPush(swTrail(),saved));return;
    }
    const results=bd.querySelector('[data-fx="results"]'),entry={id:bd._trailId,kind:'unified',query:bd.querySelector('#fxSearchQuery').value,scope:bd.querySelector('[data-fx="scope"]').value,scroll:results.scrollTop,row:bd._selectedKey||(hit?DeckWorkflowReview.hitKey(hit):null),hits:bd._hits||[],coverage:bd._coverage||[],status:bd.querySelector('.fx-status').textContent,at:Date.now()};
    fxSave(SW_TRAIL,DeckWorkflowReview.trailPush(swTrail(),entry));fxSave('deck_search_back_v1',entry);
  }
  async function fxCoverageData(docs){
    const issues=[],known=new Map();
    for(const item of [...libPool(),...deckHistItems(),...slots.filter(Boolean)])if(item.url)known.set(deckCanonUrl(item.url),{url:item.url,label:item.title||item.label||item.url,channel:item.channel||'',segments:[],notes:{},summary:false,visual:false});
    if(!docs)try{docs=await window.DeckHistoryIntelligence.syncSaved();}catch(error){issues.push('Saved transcript library: '+error.message);try{docs=await window.DeckHistoryIntelligence.documents();}catch(failure){issues.push('Transcript database: '+failure.message);docs=[];}}
    for(const doc of docs||[]){const key=deckCanonUrl(doc.url),prior=known.get(key)||{};known.set(key,{...prior,...doc,label:doc.label||prior.label||doc.url,segments:doc.segments||[],notes:doc.notes||{},summary:!!doc.summary,visual:!!doc.visualIndex});}
    try{
      const list=await window.deck.transcription({action:'list'});if(!list.ok)throw Error(list.error||'Unavailable');
      for(const job of [...(list.jobs||[]).filter(job=>job.state!=='complete'),...DeckWorkflowReview.transcriptJobs(list.jobs||[],job=>deckCanonUrl(job.sourceUrl||pathToFileUrl(job.file)))]){
        const url=job.sourceUrl||pathToFileUrl(job.file),key=deckCanonUrl(url),prior=known.get(key)||{};let segments=prior.segments||[],notes=prior.notes||{};
        try{const read=await window.deck.transcription({action:'read',id:job.id});if(!read.ok)throw Error(read.error||'Unreadable');if(read.segments?.length)segments=DeckWorkflowReview.mergeSegments(segments,read.segments);notes={...notes,...read.notes};}catch(error){issues.push((job.name||job.id)+': '+error.message);}
        known.set(key,{...prior,url,label:prior.label||job.name||url,segments,notes,summary:prior.summary||Object.keys(notes).some(key=>/summary|recap/i.test(key)),state:job.state,jobId:job.id,from:job.from,to:job.to,duration:job.duration});
      }
    }catch(error){issues.push('Local transcription index: '+error.message);}
    const rows=[...known.values()].map(row=>{const ranges=[];for(const segment of (row.segments||[]).filter(segment=>segment.t>=0&&segment.d>0).sort((a,b)=>a.t-b.t)){const last=ranges.at(-1),end=segment.t+segment.d;if(last&&segment.t<=last[1]+.05)last[1]=Math.max(last[1],end);else ranges.push([segment.t,end]);}return {...row,key:deckCanonUrl(row.url),ranges,transcript:row.segments?.length>0,untimed:row.segments?.some(segment=>segment.t<0),jobComplete:row.state==='complete',fullRecording:row.state==='complete'&&row.from===0&&row.to>=row.duration};});
    rows.issues=issues;return rows;
  }
  async function fxUnifiedSearch(query='',restored=null){
    const bd=fxDialog('fxUnifiedSearch','Search notes, chat, transcripts and metadata'),box=bd.querySelector('.fx-body');bd._trailId=restored?.id||crypto.randomUUID();
    box.innerHTML='<div class="fx-row"><input id="fxSearchQuery" type="search" aria-label="Search saved content"><select data-fx="scope" aria-label="Search scope"><option value="all">All indexes</option><option value="metadata">Metadata</option><option value="notes">Notes</option><option value="transcript">Transcripts</option><option value="chat">Saved chat</option></select><button data-fx="run" type="button">Search</button></div><div data-fx="coverage" class="wr-index-status" aria-label="Index coverage"></div><div data-fx="results" role="list" style="max-height:48vh;overflow:auto"></div>';
    const q=key=>box.querySelector('[data-fx="'+key+'"]'),input=box.querySelector('#fxSearchQuery'),results=q('results'),scope=q('scope'),status=bd.querySelector('.fx-status');let generation=0;
    input.value=query;scope.value=restored?.scope||'all';
    const coverage=rows=>{bd._coverage=rows;q('coverage').replaceChildren();for(const row of rows){const p=document.createElement('p');p.textContent=row;q('coverage').append(p);}};
    const paint=hits=>{
      bd._hits=hits;results.replaceChildren();for(const hit of hits){
        const row=document.createElement('div');row.className='fx-search-hit';row.dataset.hit=DeckWorkflowReview.hitKey(hit);row.setAttribute('role','listitem');if(row.dataset.hit===bd._selectedKey)row.setAttribute('aria-current','true');
        const button=fxButton(hit.kind+' · '+hit.title+(hit.t>=0?' · '+fmtTime(hit.t):''),async()=>{
          bd._selectedKey=row.dataset.hit;results.querySelector('[aria-current]')?.removeAttribute('aria-current');row.setAttribute('aria-current','true');fxRememberNav(hit);
          if(!hit.url){const quote=fxDialog('fxSavedChat','Saved chat message');quote.querySelector('.fx-body').textContent=hit.text;return;}
          button.disabled=true;status.textContent='Opening result…';
          try{const opened=await window.DeckHistoryIntelligence.jump(hit.url,Math.max(0,hit.t||0));if(opened){bd.remove();}else{status.textContent='The recording could not be opened. Your search is still here.';button.disabled=false;}}catch(error){status.textContent='Could not open this result: '+error.message;button.disabled=false;}
        });const p=document.createElement('p');p.textContent=hit.text;row.append(button,p);results.append(row);
      }
      if(!hits.length)results.textContent='No saved results match. Check index coverage above.';
    };
    const run=async()=>{
      const token=++generation,text=input.value.trim(),kind=scope.value;paint([]);coverage([]);results.setAttribute('aria-busy','true');status.textContent='Searching saved indexes…';
      if(text.length<2){paint([]);coverage([]);status.textContent='Type at least two characters.';results.removeAttribute('aria-busy');return;}
      try{
        const rows=await fxCoverageData();if(token!==generation||!bd.isConnected)return;
        const hits=DeckWorkflowReview.collect(rows,fxRead('deck_slot_notes_v1'),text,kind,fxRead('deck_time_notes_v1')),states=[];const selected=name=>kind==='all'||kind===name;
        states.push('Metadata: '+(selected('metadata')?rows.length+' known recordings searched.':'not searched.'));
        states.push('Notes: '+(selected('notes')?'saved slot and transcript notes searched.':'not searched.'));
        states.push('Transcripts: '+(selected('transcript')?rows.filter(row=>row.transcript).length+'/'+rows.length+' known recordings indexed. Missing speech ranges remain incomplete.':'not searched.'));
        if(selected('chat'))try{const chat=await window.deck.chatLogSearch({q:text,days:365,limit:60});if(!chat.ok)throw Error(chat.error||'Unavailable');for(const row of chat.rows||[])hits.push({kind:'chat',url:'',title:row.p+' · '+row.c+' · '+row.u,text:row.m,t:-1,sourceId:JSON.stringify([row.p,row.c,row.u,row.t,row.id])});states.push('Chat: saved messages from the last 365 days; '+(chat.rows?.length>=60?'60-result limit reached.':'uncached messages are not indexed.'));}catch(error){states.push('Chat unavailable: '+error.message);}else states.push('Chat: not searched.');
        if(token!==generation||!bd.isConnected)return;
        states.push(...rows.issues.map(issue=>'Incomplete: '+issue));coverage(states);bd._selectedKey=null;paint(hits.slice(0,300));status.textContent=Math.min(hits.length,300)+' results'+(hits.length>300?' · 300-result display limit':'')+' · contributing indexes: '+([...new Set(hits.map(hit=>hit.kind))].join(', ')||'none');
      }catch(error){if(token===generation&&bd.isConnected){paint([]);status.textContent='Search unavailable: '+error.message;}}finally{if(token===generation)results.removeAttribute('aria-busy');}
    };
    q('run').onclick=run;input.oninput=()=>{generation++;paint([]);coverage([]);results.removeAttribute('aria-busy');status.textContent='Press Enter or Search to update results.';};input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();run();}};scope.onchange=run;
    if(restored){bd._selectedKey=restored.row;coverage(Array.isArray(restored.coverage)?restored.coverage:[restored.coverage||'Coverage unavailable for this older search.']);paint(restored.hits||[]);status.textContent='Restored search snapshot - '+(restored.hits||[]).length+' results. Search again to refresh indexes.';requestAnimationFrame(()=>{results.scrollTop=restored.scroll||0;[...results.children].find(row=>row.dataset.hit===restored.row)?.querySelector('button')?.focus({preventScroll:true});});}else if(query)void run();
    const earlier=swTrail().filter(entry=>entry.id!==bd._trailId).at(-1);if(earlier)bd.querySelector('.actions').prepend(fxButton('Earlier search',()=>fxUnifiedSearch(earlier.query,earlier)));
    input.focus();return bd;
  }
  async function fxSearchBack(){
    const saved=swTrail().at(-1);if(!saved)return fxLegacySearchBack();
    if(saved.kind==='unified'){await fxUnifiedSearch(saved.query,saved);return true;}
    if(saved.kind==='palette'){DC.scope=saved.scope||'all';openPalette();paletteInput.value=saved.query;buildPaletteItems(saved.query);const index=paletteItems.findIndex(item=>palIdentity(item)===saved.identity);deckPalSetActive(index>=0?index:Math.min(saved.index||0,Math.max(0,paletteItems.length-1)),true);requestAnimationFrame(()=>{paletteList.scrollTop=saved.scroll||0;});return true;}
    await window.DeckHistoryIntelligence.open(saved.mode);const bd=document.getElementById('historyIntelligence');if(!bd)return false;
    bd.querySelector('#intelQuery').value=saved.query;bd.querySelector('#intelWatched').checked=!!saved.watched;bd.querySelector('#intelAi').checked=!!saved.ai;
    const results=bd.querySelector('#intelResults');results.replaceChildren(...(saved.hits||[]).map(hit=>window.DeckHistoryIntelligence.resultRow(hit)));bd.querySelector('#intelStatus').textContent='Restored search snapshot. Search again to refresh results.';
    requestAnimationFrame(()=>{results.scrollTop=saved.scroll||0;[...results.children].find(row=>row.dataset.searchKey===saved.row)?.querySelector('button')?.focus({preventScroll:true});});return true;
  }
  const swBuild=buildPaletteItems;buildPaletteItems=function(){const result=swBuild.apply(this,arguments);for(const item of paletteItems)if(item.url&&!item._searchWrapped){const run=item.run;item.run=function(){fxRememberNav(item);return run.apply(this,arguments);};item._searchWrapped=true;}return result;};
  document.addEventListener('click',event=>{const row=event.target.closest?.('#intelResults .intelligence-result');if(row)document.getElementById('historyIntelligence')._searchSelected=row.dataset.searchKey;},true);
  function fxJumpOpen(i=activeSlot,initial=''){
    const owner=slots[i];if(!owner){deckToast('Load a recording before resolving a jump.');return;}
    const bd=fxDialog('fxJump','Resolve a time jump'),box=bd.querySelector('.fx-body'),input=document.createElement('input'),output=document.createElement('p'),hint=document.createElement('p');input.placeholder='1:23, +10, end-1:30, chapter 2+5, event 12:34';input.setAttribute('aria-label','Time jump expression');input.value=initial;output.setAttribute('role','status');hint.className='hint';hint.textContent='The preview is held until you edit or refresh it. Jump adds a seek-history entry.';box.append(input,output,hint);let resolved=null,previewContext='';
    const context=()=>{const p=pbPos(i),cfg=fxReplayConfig(owner.url);return {position:p?.t,duration:p?.dur,chapters:fxChapters(i),eventOffset:cfg.eventOffset};};
    const paint=()=>{const p=pbPos(i),ctx=context();previewContext=JSON.stringify({duration:ctx.duration,chapters:ctx.chapters,eventOffset:ctx.eventOffset});resolved=FW.jump(input.value,ctx);const valid=slots[i]===owner&&p&&Number.isFinite(p.dur)&&p.dur>0;output.textContent=!valid?'A controllable recording with a known duration is required.':resolved.error||'Slot '+(i+1)+' · '+(owner.label||owner.url)+' · '+resolved.label+' → '+PT.timecode(resolved.target);jump.disabled=!valid||!!resolved.error;if(!jump.disabled)fxReplayPreviewPaint(i,resolved.target,box);else box.querySelector('.fx-replay-preview')?.remove();};
    const jump=fxButton('Jump',()=>{const ctx=context(),current=JSON.stringify({duration:ctx.duration,chapters:ctx.chapters,eventOffset:ctx.eventOffset});if(slots[i]!==owner||current!==previewContext){output.textContent='The recording or its timing changed. Refresh the preview.';jump.disabled=true;return;}if(resolved?.target!=null&&ptSeek(i,resolved.target,{label:'Resolved jump'})){deckVodChatNudge(i);bd.remove();}else output.textContent='This player could not seek. The jump was not applied.';});
    bd.querySelector('.actions').prepend(fxButton('Refresh preview',paint),jump);input.oninput=paint;input.onkeydown=event=>{if(event.key==='Enter'&&!jump.disabled){event.preventDefault();jump.click();}};paint();input.focus();return bd;
  }
  Object.assign(window.__deck25,{crossIndexSearchOpen:fxUnifiedSearch,searchResultBack:fxSearchBack,searchTrail:swTrail,searchCoverage:fxCoverageData,jumpResolveOpen:fxJumpOpen});
