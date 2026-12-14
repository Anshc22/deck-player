  // Explicit scope adapters keep previews tied to the action's actual targets.
  function cpDescriptor(item){
    const label=item.label||'';
    if(label==='Mute all / unmute all (Shift+M)')return {kind:'mute',title:label};
    if(label==='Stop all streams')return {kind:'stop',title:label};
    if(label==='Clear saved resume positions')return {kind:'resume',title:label};
    if(item.__menuId==='queueClearBtn'||/^Clear (?:the )?(?:media )?queue$/i.test(label))return {kind:'queue',title:label};
    if(item.__menuId==='settingsResetAll'||/^Reset all settings(?: \(keep library\))?(?:…|\.\.\.)?$/i.test(label))return {kind:'settings',title:label};
    return null;
  }
  function cpScope(kind){
    if(kind==='queue')return ytQueue.map((row,index)=>({id:index,label:row.title||row.label||row.url}));
    if(kind==='resume')return Object.entries(fxRead('deck_resume_v1')).map(([id,row])=>({id,label:row.label||row.u||id,value:JSON.stringify({t:row.t,dur:row.dur,u:row.u})}));
    if(kind==='settings'){const kept=new Set(['deck_favorites_v1','deck_yt_queue_v1','deck_resume_v1','deck_url_history']);return Object.keys(localStorage).filter(key=>/^deck_|^set|^pb|^sp/.test(key)&&!kept.has(key)).sort().map(id=>({id,label:DECK_SET_ROWS.find(row=>row.key===id)?.label||'Saved preference: '+id}));}
    return slots.flatMap((slot,i)=>slot?[{id:i,label:'Slot '+(i+1)+' · '+(slot.label||slot.url),url:slot.url,muted:!!slot.muted,solo:!!slot.solo}]:[]);
  }
  function cpOpen(item,descriptor=cpDescriptor(item)){
    if(!descriptor)return item.run();
    const snapshot=cpScope(descriptor.kind),owners=slots.slice(),fingerprint=JSON.stringify(snapshot),bd=fxDialog('commandEffectPreview','Review command effects'),body=bd.querySelector('.fx-body'),status=bd.querySelector('.fx-status');
    const title=document.createElement('h3');title.textContent=descriptor.title;body.append(title);
    const summary=document.createElement('p');summary.textContent='Affected '+({queue:'queue items',resume:'saved positions',settings:'settings preferences',mute:'slots',stop:'slots'})[descriptor.kind]+': '+snapshot.length+'.';body.append(summary);
    if(descriptor.kind==='mute'){const willMute=slots.some((slot,i)=>slot&&!effectiveMuted(i));const p=document.createElement('p');p.textContent='All loaded slots will be '+(willMute?'muted':'unmuted')+' and solo mode will clear.';body.append(p);}
    const list=document.createElement('ul');list.className='wr-scope-list';for(const row of snapshot){const li=document.createElement('li');li.textContent=row.label;list.append(li);}body.append(list);
    const note=document.createElement('p');note.className='hint';note.textContent=({mute:'Undo preserves any later slot changes.',queue:'The queue is emptied; a notice with Undo appears afterwards.',resume:'Undo restores only positions that have not since been replaced.',settings:'The existing reset confirmation is still required.',stop:'Players will close. Reopen their media to resume from saved positions.'})[descriptor.kind];body.append(note);
    const apply=fxButton('Run command',async()=>{
      if(JSON.stringify(cpScope(descriptor.kind))!==fingerprint||['mute','stop'].includes(descriptor.kind)&&snapshot.some(row=>slots[row.id]!==owners[row.id])){status.textContent='The affected items changed. Close this preview and review the command again.';apply.disabled=true;return;}
      const before=descriptor.kind==='resume'?fxRead('deck_resume_v1'):null;
      apply.disabled=true;if(descriptor.kind==='settings')bd.style.display='none';let result;try{result=await(descriptor.kind==='settings'?deckConfigReset():item.run());}catch(error){status.textContent='The command could not finish: '+error.message;apply.disabled=false;return;}finally{bd.style.removeProperty('display');}
      if(result===false){status.textContent='Command canceled.';apply.disabled=false;return;}apply.remove();status.textContent='Command applied.';
      if(descriptor.kind==='mute'){
        const after=slots.map(slot=>slot&&{owner:slot,url:slot.url,muted:!!slot.muted,solo:!!slot.solo});
        bd.querySelector('.actions').prepend(fxButton('Undo command',event=>{let restored=0;for(const row of snapshot){const current=slots[row.id],expected=after[row.id];if(current&&current===expected?.owner&&current.url===row.url&&!!current.muted===expected.muted&&!!current.solo===expected.solo){current.muted=row.muted;current.solo=row.solo;restored++;}}applyAudioStates();updateSlotChrome();status.textContent='Restored '+restored+' unchanged slots.';event.currentTarget.disabled=true;}));
      }else if(before)bd.querySelector('.actions').prepend(fxButton('Undo command',event=>{const current=fxRead('deck_resume_v1');let count=0;for(const [key,value]of Object.entries(before))if(!Object.hasOwn(current,key)){current[key]=value;count++;}fxSave('deck_resume_v1',current);status.textContent='Restored '+count+' saved positions; newer positions kept.';event.currentTarget.disabled=true;}));
    });
    apply.dataset.keepActionLabel='';apply.disabled=!snapshot.length;bd.querySelector('.actions').prepend(apply);return bd;
  }
  const cpBuild=buildPaletteItems;
  buildPaletteItems=function(){const result=cpBuild.apply(this,arguments);for(const item of paletteItems){if(item._effectWrapped)continue;const descriptor=cpDescriptor(item);if(!descriptor)continue;const original={...item};item._effectOriginal=original;item.run=()=>cpOpen(original,descriptor);item._effectWrapped=true;item.sub='Review affected '+({mute:'slots',stop:'slots',queue:'queue items',resume:'saved positions',settings:'settings'})[descriptor.kind]+' before applying';}return result;};
  fxCommand('Clear media queue',()=>queueClearBtn.click(),'remove all queue items review effects');
  Object.assign(window.__deck25,{commandEffectPreview:label=>{const item=paletteItems.find(row=>row.label===label)||deckPaletteExtra.find(row=>row.label===label);return item&&cpOpen(item._effectOriginal||item);}});
