  const SR_KEY='deck_settings_groups_v1';
  function srRead(){const rows=fxRead(SR_KEY,[]);return Array.isArray(rows)?rows.slice(-20):[];}
  const srRecord=setxRecord;
  setxRecord=function(){const changes=setxDiff();if(changes.length){const groups=srRead();groups.push({id:crypto.randomUUID(),at:Date.now(),changes});fxSave(SR_KEY,groups.slice(-20));}return srRecord.apply(this,arguments);};
  function srDefault(el){
    const row=DECK_SET_ROWS.find(row=>row.id===el.id);
    if(row)return row.kind==='toggle'?(row.def?'1':'0'):String(row.def);
    if(Object.hasOwn(DECK_SETTINGS_FRESH,el.id)){const value=DECK_SETTINGS_FRESH[el.id];return typeof value==='boolean'?(value?'1':'0'):String(value);}
    return null;
  }
  async function srUndo(id,section){
    const group=srRead().find(group=>group.id===id);if(!group)return {ok:false,error:'This group is no longer in history.'};
    await setxEnsureOpen();for(let n=0;!SETX.snap&&n<30;n++)await setxWait(50);
    if(setxDiff().length)return {ok:false,error:'Save or cancel your pending edits before undoing a saved group.'};
    const groupsBefore=srRead(),newer=groupsBefore.slice(groupsBefore.findIndex(row=>row.id===id)+1),protectedIds=new Set(newer.flatMap(row=>row.changes.filter(change=>!change.undone).map(change=>change.id)));
    const current=Object.fromEntries(setxFields().map(el=>[el.id,setxVal(el)])),changes=group.changes.filter(change=>!section||(change.sec||'Other')===section),result=DeckWorkflowReview.selectiveRevert(current,changes.map(change=>protectedIds.has(change.id)?{...change,undone:true}:change));
    if(!result.patches.length)return {ok:false,error:'No unchanged, reversible choices remain in this group.'};
    setxSnapshot();for(const patch of result.patches)setxApply(document.getElementById(patch.id),patch.value);
    SETX.undoing=true;let ok;try{ok=await deckSaveSettings();}finally{SETX.undoing=false;}
    if(!ok)return {ok:false,error:'The undo could not be saved. Your edits remain in Settings for retry.'};
    const groups=srRead(),saved=groups.find(group=>group.id===id);if(saved)for(const change of saved.changes)if(result.patches.some(patch=>patch.id===change.id))change.undone=Date.now();fxSave(SR_KEY,groups);
    setxSnapshot();return {ok:true,restored:result.patches.length,skipped:result.skipped.length};
  }
  async function srOpen(){
    await setxEnsureOpen();for(let n=0;!SETX.snap&&n<30;n++)await setxWait(50);
    const bd=fxDialog('settingsGroupReview','Review settings changes'),body=bd.querySelector('.fx-body'),status=bd.querySelector('.fx-status');
    const paint=()=>{
      body.replaceChildren();const changes=setxDiff(),heading=document.createElement('h3');heading.textContent='Pending · '+changes.length+' changes';body.append(heading);
      const sections=new Map();for(const change of changes){const key=change.sec||'Other';if(!sections.has(key))sections.set(key,[]);sections.get(key).push(change);}
      if(!changes.length){const p=document.createElement('p');p.textContent='No pending changes.';body.append(p);}
      for(const [section,rows]of sections){const group=document.createElement('section');group.className='wr-review-group';const h=document.createElement('h4');h.textContent=section;group.append(h);for(const change of rows){const el=document.getElementById(change.id),defaultValue=srDefault(el),row=document.createElement('div');row.className='wr-setting-change';const label=document.createElement('strong');label.textContent=change.label;const values=document.createElement('p');values.textContent=change.fromT+' → '+change.toT;const def=document.createElement('small');def.textContent=change.secret?'Sensitive value hidden.':defaultValue==null?'Default unavailable for this control.':'Inherited app default: '+setxShow(el,defaultValue)+(change.to===defaultValue?' · matches default':' · override');row.append(label,values,def);if(!change.secret)row.append(fxButton('Revert pending change',()=>{setxApply(el,change.from);paint();}));group.append(row);}body.append(group);}
      const historyHeading=document.createElement('h3');historyHeading.textContent='Applied groups';body.append(historyHeading);
      for(const group of srRead().slice().reverse()){
        const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=new Date(group.at).toLocaleString()+' · '+group.changes.length+' changes';details.append(summary);
        for(const section of [...new Set(group.changes.map(change=>change.sec||'Other'))]){const rows=group.changes.filter(change=>(change.sec||'Other')===section),p=document.createElement('p');p.textContent=section+': '+rows.map(change=>change.label+(change.undone?' (undone)':'')).join(', ');details.append(p);const undo=fxButton('Undo '+section,async()=>{undo.disabled=true;const result=await srUndo(group.id,section);status.textContent=result.ok?'Restored '+result.restored+' choices; kept '+result.skipped+' later or protected choices.':result.error;paint();});undo.disabled=rows.every(change=>change.secret||change.undone);details.append(undo);}body.append(details);
      }
      apply.disabled=!changes.length;
    };
    const apply=fxButton('Apply reviewed changes',async()=>{apply.disabled=true;if(await deckSaveSettings())bd.remove();else{status.textContent='Settings were not saved. Close this review to retry in Settings.';apply.disabled=false;}});apply.dataset.keepActionLabel='';bd.querySelector('.actions').prepend(apply);
    const onSaved=()=>{if(!bd.isConnected){document.removeEventListener('deck-settings-saved',onSaved);return;}paint();};
    document.addEventListener('deck-settings-saved',onSaved);
    paint();return bd;
  }
  const srButton=fxButton('Review changes',srOpen);srButton.id='settingsReviewChanges';srButton.dataset.actionIcon='list';srButton.dataset.keepActionLabel='';const srSaveBtn=document.getElementById('settingsSave');if(srSaveBtn)srSaveBtn.before(srButton);
  fxCommand('Review pending settings and applied groups…',srOpen,'settings preview defaults group undo changes');
  Object.assign(window.__deck25,{settingsGroupReview:srOpen,settingsGroups:srRead,settingsGroupUndo:srUndo});
