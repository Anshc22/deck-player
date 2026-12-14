  // Named, local disclosures preserve the real controls and their handlers.
  function deckControlsGroup(host,id,label,nodes){
    if(!host||host.querySelector('#'+id))return null;
    nodes=nodes.filter(Boolean);if(!nodes.length)return null;
    const details=document.createElement('details');details.id=id;details.className='deck-controls-details';
    const summary=document.createElement('summary'),title=document.createElement('span'),count=document.createElement('small'),body=document.createElement('div');
    title.textContent=label;summary.append(title,count);body.className='deck-controls-body';details.append(summary,body);host.append(details);nodes.forEach(node=>body.append(node));
    const filters=/Filters|SearchOptions/.test(id),initial=new Map([...body.querySelectorAll('input,select')].map(input=>[input,filters?(input.type==='checkbox'?input.defaultChecked:input.tagName==='SELECT'?([...input.options].find(option=>option.defaultSelected)||input.options[0])?.value:input.defaultValue):(input.type==='checkbox'?input.checked:input.value)]));
    const paint=()=>{let changed=0;for(const [input,value]of initial)if((input.type==='checkbox'?input.checked:input.value)!==value)changed++;count.textContent=changed?changed+' changed':'';};
    body.addEventListener('change',paint);body.addEventListener('input',paint);paint();
    details.addEventListener('keydown',event=>{if(event.key==='Escape'&&details.open){event.preventDefault();event.stopPropagation();details.open=false;summary.focus();}});
    return details;
  }
  function deckArrangeControls(root){
    if(!root)return;
    const group=(selector,id,label,keep)=>{const host=root.querySelector(selector);if(!host||host.querySelector('#'+id))return;const nodes=[...host.children].filter(node=>!keep(node));return deckControlsGroup(host,id,label,nodes);};
    if(root.id==='vodBrowser'&&!root.classList.contains('vb-unified')){
      group('.vb-filters','deckVodFilters','Filters & actions',node=>node.matches('.vb-filter')||!!node.querySelector('.vb-sort'));
      group('.vb-res-filters','deckVodSearchFilters','Search filters',node=>node.matches('.vb-res-filter')||!!node.querySelector('.vb-res-sort'));
      group('.vb-search','deckVodSearchScope','Search options',node=>!node.matches('.vb-plat,.vb-search-type'));
    }
    if(root.id==='histSearchModal'){
      group('.hs-filters','deckHistoryFilters','Filter history',node=>node.matches('.hs-q,#hsSort'));
      group('.hs-tools-actions','deckHistoryManage','Manage history',()=>false);
    }
    if(root.id==='subModal'){
      const tools=root.querySelector('.sub-tools');if(tools)deckControlsGroup(tools,'deckSubtitleAppearance','Subtitle appearance',[...tools.querySelectorAll(':scope > .sub-ctl')]);
      const appearance=root.querySelector('#deckSubtitleAppearance .deck-controls-body'),style=root.querySelector('.px-style');if(appearance&&style&&!appearance.contains(style))appearance.append(style);
      group('#subSearchForm','deckSubtitleSearchOptions','Search options',node=>node.matches('#subQ,#subSearch'));
    }
  }
  if(typeof vbBuild==='function'){const build=vbBuild;vbBuild=function(){const result=build.apply(this,arguments);deckArrangeControls(deckVB.el);return result;};}
  if(typeof deckHistOpen==='function'){const open=deckHistOpen;deckHistOpen=function(){const result=open.apply(this,arguments);deckArrangeControls(document.getElementById('histSearchModal'));return result;};}
  if(typeof msModal==='function'){const modal=msModal;msModal=function(){const result=modal.apply(this,arguments);deckArrangeControls(result);return result;};}
  if(typeof subOpen==='function'){const open=subOpen;subOpen=function(){const result=open.apply(this,arguments);deckArrangeControls(result);return result;};}
  DeckStartup.register('control-hierarchy',function(){
    const tools=document.querySelector('.du-library-tools');if(tools&&!tools.closest('.deck-controls-details')){const parent=tools.parentElement;deckControlsGroup(parent,'deckLibraryView','View options',[tools]);}
    const snap=document.getElementById('setSnapLeft')?.closest('.set-actions');if(snap)deckControlsGroup(snap,'deckWindowPosition','Position window',[...snap.children]);
  },['library']);
  Object.assign(window.__deck25,{arrangeControls:deckArrangeControls});
