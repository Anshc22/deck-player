  const WREV={key:'deck_workspace_revisions_v1',restoring:false,timer:0};
  function wrRead(){const raw=fxRead(WREV.key,[]);return Array.isArray(raw)?raw.filter(e=>e&&e.snapshot&&Array.isArray(e.snapshot.slots)):[];}
  function wrSnapshot(){return window.__deck25.workspaceSnapshot?.();}
  function wrCapture(snapshot=wrSnapshot(),label=''){
    if(!snapshot||WREV.restoring||!deckSessionMainWindow())return false;
    snapshot={...snapshot,positions:snapshot.positions?.map((p,i)=>snapshot.slots[i]?p:null)};
    const all=wrRead(),name=snapshot.name||'Current',same=all.filter(e=>e.snapshot.name===name),next=DeckWorkspaceRevisions.append(same,snapshot,label);
    if(next.length===same.length&&next.at(-1)?.id===same.at(-1)?.id)return false;
    let entries=[...all.filter(e=>e.snapshot.name!==name),...next].sort((a,b)=>a.at-b.at).slice(-100);while(JSON.stringify(entries).length>1500000&&entries.length>1)entries.shift();fxSave(WREV.key,entries);return next.at(-1);
  }
  async function wrRestore(id,layoutOnly=true){
    if(WREV.restoring)throw Error('A workspace restore is already running.');
    const entry=wrRead().find(e=>e.id===id);if(!entry)throw Error('This workspace revision is no longer available.');wrCapture(wrSnapshot(),'Before restoring '+entry.label);WREV.restoring=true;
    try{const snapshot=entry.snapshot;if(layoutOnly){const occupied=slots.reduce((highest,s,i)=>s?i+1:highest,0);layoutCount=Math.max(snapshot.layoutCount||1,minimalLayoutFor(Math.max(1,occupied)));layoutAutoFit=!!snapshot.autoFit;applyLayout();deckWorkspaceApply({...snapshot.ws,activeSlot});persistLayoutCrash();return {layoutOnly:true,slots:slots.filter(Boolean).length};}
      await window.__deck25.workspaceSwitch(snapshot,false);return {layoutOnly:false};
    }finally{WREV.restoring=false;}
  }
  function wrOpen(){
    const bd=fxDialog('workspaceHistory','Workspace version history'),body=bd.querySelector('.fx-body'),status=bd.querySelector('.fx-status');
    const paint=()=>{body.replaceChildren();const intro=document.createElement('p');intro.className='hint';intro.textContent='Automatic checkpoints and named revisions. Restore layout keeps current players, positions and audio. Full restore opens the saved sources. Up to 20 revisions per workspace, with a shared storage cap.';body.append(intro);
      const name=document.createElement('input');name.placeholder='Revision name';name.setAttribute('aria-label','Revision name');const save=fxButton('Save revision',()=>{wrCapture(wrSnapshot(),name.value.trim()||'Named revision');paint();status.textContent='Revision saved.';});const bar=document.createElement('div');bar.className='sw-toolbar';bar.append(name,save);body.append(bar);
      const current=wrSnapshot(),entries=wrRead().slice().reverse();if(!entries.length)body.append(document.createTextNode('No revisions yet. Save the current workspace to start.'));
      for(const entry of entries){const row=document.createElement('section');row.className='wr-revision';row.dataset.revisionId=entry.id;const heading=document.createElement('strong');heading.textContent=entry.snapshot.name+' · '+entry.label+' · '+new Date(entry.at).toLocaleString();const diff=DeckWorkspaceRevisions.difference(entry.snapshot,current),detail=document.createElement('p');detail.textContent='Saved '+entry.snapshot.layoutCount+'-slot layout · '+entry.snapshot.slots.filter(Boolean).length+' sources. Since then: '+diff.added.length+' added, '+diff.removed.length+' removed'+(diff.layout?', layout changed':'')+'.';const preview=document.createElement('div');preview.className='wr-preview';preview.style.gridTemplateColumns='repeat('+Math.ceil(Math.sqrt(entry.snapshot.layoutCount||1))+',minmax(0,1fr))';for(let i=0;i<entry.snapshot.layoutCount;i++){const cell=document.createElement('span');cell.textContent=entry.snapshot.slots[i]?.label||entry.snapshot.slots[i]?.url||'Empty slot';preview.append(cell);}const bar=document.createElement('div');bar.className='sw-toolbar';for(const [label,only]of [['Restore layout',true],['Restore full workspace',false]])bar.append(fxButton(label,async()=>{try{const result=await wrRestore(entry.id,only);status.textContent=result.layoutOnly?'Layout restored. Current players and their positions were preserved.':'Full workspace restored.';}catch(error){status.textContent=error.message;}}));row.append(heading,detail,preview,bar);body.append(row);}
    };paint();return bd;
  }
  window.DeckWorkspaceHistory={capture:wrCapture};window.addEventListener('beforeunload',()=>{try{wrCapture();}catch(error){deckWarn('workspace-revision',error);}});
  deckHookAfter('applyLayout', '259-workspace-history', () => { clearTimeout(WREV.timer); WREV.timer = setTimeout(() => { try { wrCapture(); } catch (error) { deckWarn('workspace-revision', error); } }, 700); }, { order: 90 });
  deckHook('loadUrl','259-revision',function(next,args){try{wrCapture();}catch(error){deckWarn('workspace-revision',error);}return next(args);},{order:-99999});
  setTimeout(()=>{try{wrCapture();}catch(error){deckWarn('workspace-revision',error);}},3500);
  fxCommand('Workspace version history…',wrOpen,'workspace checkpoint revision compare restore layout');Object.assign(window.__deck25,{workspaceHistoryOpen:wrOpen,workspaceRevisionCapture:wrCapture,workspaceRevisionRead:wrRead,workspaceRevisionRestore:wrRestore});
