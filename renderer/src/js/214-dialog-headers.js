  // Dialog headings stay within the dialog's own scroll container. Fixed-layout
  // workspaces already keep their header outside their scrolling content.
  function deckStickyDialog(back,host){
    if(!host||back.id==='settingsModal'||back.classList.contains('palette-backdrop'))return;
    const heading=host.querySelector('h2,h1,h3');if(!heading)return;let header=heading;
    if(heading.parentElement===host){
      header=document.createElement('div');header.className='deck-dialog-header deck-dialog-header-created';host.insertBefore(header,heading);header.append(heading);
    }else{while(header.parentElement&&header.parentElement!==host)header=header.parentElement;if(header===host)return;if(!header.classList.contains('deck-dialog-header'))header.classList.add('deck-dialog-header');}
    const close=host.querySelector(':scope > .modal-x');if(close){close.dataset.modalX='';header.append(close);}
    // Only the final action row is a footer; toolbar actions stay with content.
    const footer=[...host.children].filter(el=>el.classList.contains('actions')).at(-1);
    if(footer&&footer.querySelector('button')){
      if(!footer.classList.contains('deck-dialog-footer'))footer.classList.add('deck-dialog-footer');
      if(!host.classList.contains('deck-dialog-scroll'))host.classList.add('deck-dialog-scroll');
    }
    const cs=getComputedStyle(host);
    const background=cs.backgroundColor;
    if(header.style.backgroundColor!==background)header.style.backgroundColor=background;
    const isCreated=header.classList.contains('deck-dialog-header-created');
    const pt=isCreated?Math.max(0,Math.round(parseFloat(cs.paddingTop)||0)):0;
    const pl=isCreated?Math.max(0,Math.round(parseFloat(cs.paddingLeft)||0)):0;
    const pr=isCreated?Math.max(0,Math.round(parseFloat(cs.paddingRight)||0)):0;
    if(isCreated){
      const sPt=pt+'px',sPl=pl+'px',sPr=pr+'px';
      if(header.style.getPropertyValue('--deck-hdr-pt')!==sPt)header.style.setProperty('--deck-hdr-pt',sPt);
      if(header.style.getPropertyValue('--deck-hdr-pl')!==sPl)header.style.setProperty('--deck-hdr-pl',sPl);
      if(header.style.getPropertyValue('--deck-hdr-pr')!==sPr)header.style.setProperty('--deck-hdr-pr',sPr);
    }
    header.classList.toggle('deck-header-too-tall',header.getBoundingClientRect().height>Math.min(180,innerHeight*.35));
    const visibleHdrH=Math.max(0,header.offsetHeight-pt);
    host.querySelectorAll('table:has(thead)').forEach(table=>{let parent=table.parentElement;while(parent&&parent!==host&&!/(auto|scroll)/.test(getComputedStyle(parent).overflowY))parent=parent.parentElement;if(!table.classList.contains('deck-sticky-table'))table.classList.add('deck-sticky-table');const top=parent===host?visibleHdrH+'px':'0px';if(table.style.getPropertyValue('--deck-table-top')!==top)table.style.setProperty('--deck-table-top',top);});
  }
  (function(){
    const tracked=new Set(),observer=new ResizeObserver(entries=>{for(const {target}of entries){if(!target.isConnected){observer.unobserve(target);tracked.delete(target);continue;}const back=target.closest('.modal-backdrop');if(back?.classList.contains('open'))deckStickyDialog(back,target);}});
    const scan=(force)=>{for(const host of tracked)if(!host.isConnected||!host.closest('.modal-backdrop.open')){observer.unobserve(host);tracked.delete(host);}document.querySelectorAll('.modal-backdrop.open').forEach(back=>{const host=back.querySelector(':scope > .modal');if(!host)return;
      // Re-preparing an unchanged dialog re-runs computed styles, a bounding
      // rect and every :has(thead) query. A watched dialog only needs that
      // again when the theme/appearance changes (force), its header was
      // rebuilt away, or a fresh close button is waiting to be moved in.
      if(!force&&host._deckStickyReady&&host.querySelector(':scope > .deck-dialog-header')&&!host.querySelector(':scope > .modal-x'))return;
      deckStickyDialog(back,host);host._deckStickyReady=true;
      if(!tracked.has(host)){tracked.add(host);observer.observe(host);}});};
    let pending=false;
    new MutationObserver((records)=>{if(pending)return;
      // Class churn from thumbnails, buttons and list rows is not a dialog
      // change. Only rescan when the mutation touches a dialog or the root
      // (theme switches change the documentElement/body class).
      let relevant=false;
      for(const r of records){const t=r.target;if(!t||t.nodeType!==1)continue;if(t===document.documentElement||t===document.body||t.matches?.('.modal-backdrop,.modal,.deck-dialog-header')||t.closest?.('.modal-backdrop')){relevant=true;break;}}
      if(!relevant)return;
      pending=true;requestAnimationFrame(()=>{pending=false;scan(false);});
    }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
    scan(true);
  })();
