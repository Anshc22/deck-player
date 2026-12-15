  DeckStartup.register("preview-tools", function(){
  // Theme hover previews and recent themes live in Settings, beside the saved theme choice.
  (function() {
    const RECENT='deck_recent_themes_v1',COLLAPSED_COUNT=18;let activeSelect='setTheme',toneFilter='all',expanded=false;
    // The preview row's queue button is a tick when the item is queued.
    // Hovering/focusing it turns the tick into a remove cross, so the same
    // click target clearly reads as "remove from the Media queue".
    function sectionQueuePaint(b, force){
      if(!b)return;
      const on=deckInQueue(b.dataset.url)>=0;
      b.setAttribute('aria-pressed',String(on));
      b.title=(on?'Remove from Media library: ':'Add to Media library: ')+(b.dataset.label||'item');
      b.setAttribute('aria-label',b.title);
      const hot=force==='hot'||b.matches(':hover')||b.contains(document.activeElement);
      b.textContent=on?(hot?'\u00d7':'\u2713'):'+';
    }
    const recent=()=>{try{return JSON.parse(localStorage.getItem(RECENT)||'[]').filter(id=>deckThemeFind(id)).slice(0,8);}catch(_){return [];}};
    function remember(id){if(!deckThemeFind(id))return;localStorage.setItem(RECENT,JSON.stringify([id,...recent().filter(x=>x!==id)].slice(0,8)));}
    const applyTheme=deckApplyEffectiveTheme;deckApplyEffectiveTheme=function(){const result=applyTheme.apply(this,arguments);remember(result);return result;};
    let previewSnapshot=null;
    function restore(){if(previewSnapshot){deckThemePreviewVisual(previewSnapshot.theme,previewSnapshot.accent);previewSnapshot=null;}}
    function selectedId(){const select=document.getElementById(activeSelect)||document.getElementById('setTheme');return (select&&select.value)||'default';}
    function choose(id){if(!previewSnapshot)previewSnapshot={theme:DECK25.effectiveTheme||deckEffectiveTheme(),accent:DECK25.accent||''};const select=document.getElementById(activeSelect)||document.getElementById('setTheme');if(!select)return;select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));const t=deckThemeFind(id);if(t&&typeof deckThemePreviewVisual==='function')deckThemePreviewVisual(id,deckThemeOwnAccent(t));paint(true);}
    function swatch(id){const t=deckThemeFind(id),b=document.createElement('button'),cur=selectedId()===id;b.type='button';b.className='settings-theme-swatch'+(cur?' active':'');b.dataset.theme=id;b.textContent=t.label||id;b.setAttribute('aria-label','Select theme '+(t.label||id));b.setAttribute('aria-pressed',String(cur));deckThemeSwatchStyle(b,t);b.onclick=()=>choose(id);return b;}
    function clearSwatches(){ toneFilter='all'; expanded=false; const inp=document.getElementById('themeHoverSearch'); if(inp)inp.value='';
      const host=document.getElementById('settingsThemeHover');
      if(!host)return;
      host.querySelector('.settings-theme-recents')?.replaceChildren();
      host.querySelector('.settings-theme-grid')?.replaceChildren();
      const mw=host.querySelector('.settings-theme-more-wrap');if(mw)mw.hidden=true;
    }
    function paint(force){
      const select=document.getElementById('setTheme');if(!select)return;
      if(!force && select.offsetParent===null)return;
      let host=document.getElementById('settingsThemeHover');
      if(!host){host=document.createElement('div');host.id='settingsThemeHover';host.className='settings-theme-hover';host.innerHTML='<div class="settings-theme-controls"><label>Select for <select id="themePreviewTarget"><option value="setTheme">Manual theme</option><option value="setThemeDay">Day theme</option><option value="setThemeNight">Night theme</option></select></label><input type="search" id="themeHoverSearch" aria-label="Find a theme" placeholder="Find a theme"><span class="settings-theme-filters" role="tablist" aria-label="Filter themes by tone"><button type="button" class="pin-btn" data-tone="all" role="tab">All <em></em></button><button type="button" class="pin-btn" data-tone="dark" role="tab">Dark <em></em></button><button type="button" class="pin-btn" data-tone="light" role="tab">Light <em></em></button></span></div><div class="settings-theme-recents" aria-label="Recent themes"></div><div class="settings-theme-grid" aria-label="Theme swatches"></div><div class="settings-theme-more-wrap" hidden><button type="button" class="settings-theme-more-btn" id="settingsThemeMoreBtn" aria-expanded="false" data-no-action-icon>Show more themes</button></div><p class="hint settings-theme-empty" hidden>No theme matches.</p><small class="hint">Click a theme to select and preview it; Save keeps it.</small>';select.closest('.row').after(host);host.querySelector('#themeHoverSearch').oninput=()=>paint(true);host.querySelector('#themePreviewTarget').onchange=e=>{activeSelect=e.target.value;paint(true);};host.querySelectorAll('[data-tone]').forEach(b=>{b.onclick=()=>{toneFilter=b.dataset.tone;paint(true);};});host.querySelector('#settingsThemeMoreBtn').onclick=()=>{expanded=!expanded;paint(true);};}
      const r=host.querySelector('.settings-theme-recents');r.replaceChildren();
      const q0=host.querySelector('#themeHoverSearch').value.trim().toLowerCase();
      const matchTone=(t)=>toneFilter==='all'||(toneFilter==='dark'&&!t.light)||(toneFilter==='light'&&!!t.light);
      const matchQuery=(t)=>!q0||(t.label+' '+t.id).toLowerCase().includes(q0);
      const recShown=recent().map(id=>deckThemeFind(id)).filter(t=>t&&matchTone(t)&&matchQuery(t));
      if(recShown.length){const text=document.createElement('span');text.textContent='Recent';r.append(text);for(const t of recShown)r.append(swatch(t.id));}
      const all=deckAllThemes();
      const counts={all:all.length,dark:all.filter(t=>!t.light).length,light:all.filter(t=>!!t.light).length};
      host.querySelectorAll('[data-tone]').forEach(b=>{const on=b.dataset.tone===toneFilter;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));const em=b.querySelector('em');if(em)em.textContent=counts[b.dataset.tone];});
      const grid=host.querySelector('.settings-theme-grid'),q=host.querySelector('#themeHoverSearch').value.trim().toLowerCase();grid.replaceChildren();
      const shown=all.filter(t=>(toneFilter==='all'||(toneFilter==='dark'&&!t.light)||(toneFilter==='light'&&!!t.light))&&(!q||(t.label+' '+t.id).toLowerCase().includes(q))).sort((a,b)=>String(a.label||a.id).localeCompare(String(b.label||b.id),undefined,{sensitivity:'base'}));
      const canCollapse=!q&&shown.length>COLLAPSED_COUNT;
      const visible=canCollapse&&!expanded?shown.slice(0,COLLAPSED_COUNT):shown;
      for(const t of visible)grid.append(swatch(t.id));
      const moreWrap=host.querySelector('.settings-theme-more-wrap'),moreBtn=host.querySelector('#settingsThemeMoreBtn');
      if(moreWrap&&moreBtn){
        moreWrap.hidden=!canCollapse;
        if(canCollapse){
          const rest=shown.length-COLLAPSED_COUNT;
          moreBtn.textContent=expanded?'Show fewer themes':'Show more themes (+'+rest+')';
          moreBtn.setAttribute('aria-expanded',String(expanded));
        }
      }
      const emptyEl=host.querySelector('.settings-theme-empty');
      if(emptyEl)emptyEl.hidden=shown.length>0;
    }
    document.addEventListener('click',e=>{const tb=e.target.closest?.('#settingsThemeHover [data-tone]');if(tb){toneFilter=tb.dataset.tone;paint(true);return;}if(e.target.closest('#settingsBtn,.set-nav-item'))setTimeout(()=>paint(false),150);if(e.target.closest('#settingsCancel'))restore();},true);
    document.getElementById('settingsSave')?.addEventListener('deck-settings-prepare',restore);
    deckSettingsOnCommit(document.getElementById('settingsSave'),()=>{remember(deckEffectiveTheme());paint(false);});
    const modal=document.getElementById('settingsModal');
    const syncSwatches=()=>{const sel=document.getElementById('setTheme');if(modal&&modal.classList.contains('open')&&sel&&sel.offsetParent!==null)paint(true);else if(!modal||!modal.classList.contains('open')){restore();clearSwatches();}};
    if(modal)new MutationObserver(syncSwatches).observe(modal,{attributes:true,attributeFilter:['class']});
    const appSec=document.getElementById('setTheme')?.closest('.row');
    if(appSec)new MutationObserver(syncSwatches).observe(appSec,{attributes:true,attributeFilter:['class','hidden','style']});
    deckSettingsSelect({id:'setTooltipDelay',key:'deck_tooltip_delay',def:'0',section:'Appearance',label:'Tooltip delay',options:[['0','Instant'],['150','150 ms'],['300','300 ms'],['600','600 ms'],['1000','1 second']]});
    deckSettingsSelect({id:'setTooltipAutoHide',key:'deck_tooltip_autohide',def:'1500',section:'Appearance',label:'Tooltip auto-hide',options:[['1000','1 second'],['1500','1.5 seconds'],['2500','2.5 seconds'],['4000','4 seconds'],['0','Never']]});
    deckSettingsSelect({id:'setTooltipSize',key:'deck_tooltip_size',def:'normal',section:'Appearance',label:'Preview size',options:[['compact','Compact'],['normal','Normal'],['large','Large']]});
    deckSettingsToggle({id:'setTooltipPin',key:'deck_tooltip_pin',def:true,section:'Appearance',label:'Allow pinning previews',hint:'Pin keeps the preview open while you use its rows. Escape closes it.'});
    // ——— Section preview pane: live rows ———
    // The pane mirrors the hovered group's items. A removal anywhere (the
    // pane's own queue cross, a queue row / Remove selected / Clear, Watch
    // later ×, Clear watched, Continue watching ×, Up next, a detached window
    // command or Undo) rebuilds that list. The pane follows its group by key,
    // so the removed video leaves the pane at once while the section still
    // has rows; a section left empty closes the pane.
    const PP={head:null,box:null,key:'',obs:null,artwork:null,frame:0};
    function ppItems(head){
      if(!head)return [];
      // The keep-render pass can graft an old row into a fresh group heading.
      // Resolve membership against logical rows, including offscreen ones,
      // rather than treating the heading's discarded row objects as removals.
      const box=DeckWindowedList.owner(head)||head.parentElement,available=new Map();
      if(box)for(const el of DeckWindowedList.children(box)){const url=window.DeckLibraryWorkflows.itemOf(el).url;if(url){if(!available.has(url))available.set(url,[]);available.get(url).push(el);}}
      return (head._lgItems||[]).map(el=>available.get(window.DeckLibraryWorkflows.itemOf(el).url)?.shift()).filter(el=>el&&DeckWindowedList.contains(el)&&!el.hidden&&el.style.display!=='none')
        .map(el=>window.DeckLibraryWorkflows.itemOf(el)).filter(it=>it.url)
        .map(it=>({...it,label:it.label||deckFriendlyLabel(it.url,it.url),thumb:deckVinfoGet(it.url)?.thumb||deckTipThumb(it.url)||''}));
    }
    function ppStop(){
      PP.head=PP.box=null;PP.key='';
      if(PP.obs){PP.obs.disconnect();PP.obs=null;}
      if(PP.artwork){PP.artwork.disconnect();PP.artwork=null;}
      if(PP.frame){cancelAnimationFrame(PP.frame);PP.frame=0;}
    }
    function ppClose(){
      ppStop();
      try{document.dispatchEvent(new CustomEvent('deck-hide-tooltip'));}catch(e){if(typeof deckWarn==='function')deckWarn('219-preview-settings:close',e);}
    }
    function ppRefresh(){
      const tip=document.getElementById('deckFloatTip');
      if(!tip||!tip.classList.contains('show')||!tip.classList.contains('section-preview'))return;
      if(!PP.box||!PP.box.isConnected){ppClose();return;}
      let head=null;
      try{head=DeckWindowedList.children(PP.box).find(node=>node.matches('.lg-head')&&node.dataset.lgKey===PP.key);}catch(e){if(typeof deckWarn==='function')deckWarn('219-preview-settings:refresh',e);}
      // A regroup removes heads and appends fresh ones in the same pass. A
      // still-connected old head means the section kept its videos; a head
      // that is gone means the group itself was removed.
      if(!head){if(PP.head&&DeckWindowedList.contains(PP.head))head=PP.head;else{ppClose();return;}}
      PP.head=head;ppPaint(head,tip);
    }
    function ppSoon(){
      if(PP.frame)return;
      PP.frame=requestAnimationFrame(()=>{PP.frame=0;ppRefresh();});
    }
    function ppMetadataPaint(pane){
      const html=deckMediaTipHtml(pane.dataset.url,'Right-click for video actions · drag to a stream slot',pane._label),key=typeof deckVisualMarkupKey==='function'?deckVisualMarkupKey(html):html;
      if(pane._htmlKey===key)return;
      const scroll=pane.scrollTop;pane.innerHTML=html;pane._htmlKey=key;pane.scrollTop=scroll;
    }
    function ppMetadata(tip,it,rowEl){
      let pane=tip.querySelector('.section-video-preview');
      if(!pane){pane=document.createElement('aside');pane.className='section-video-preview media-tip';pane.tabIndex=0;pane.setAttribute('role','region');pane.setAttribute('aria-label','Video metadata preview');pane.addEventListener('keydown',event=>{if(!event.altKey&&!event.metaKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key))event.stopPropagation();});tip.querySelector('.section-preview-items').after(pane);}
      const nextRow=rowEl||tip.querySelector('.section-preview-row[data-url="'+CSS.escape(it.url)+'"]');
      if(tip._activePreviewRow&&tip._activePreviewRow!==nextRow)tip._activePreviewRow.removeAttribute('data-preview-active');
      if(nextRow){nextRow.setAttribute('data-preview-active','true');tip._activePreviewRow=nextRow;}
      pane.setAttribute('aria-label','Video preview: '+it.label);
      if(pane.dataset.url===it.url&&pane._label===it.label){ppMetadataPaint(pane);return;}
      const changedUrl=pane.dataset.url!==it.url;
      pane.dataset.url=it.url;pane.dataset.dragUrl=it.url;pane._label=it.label;if(changedUrl)pane.scrollTop=0;
      const paint=()=>{if(pane.isConnected&&pane.dataset.url===it.url)ppMetadataPaint(pane);};
      if(pane._paintRaf)cancelAnimationFrame(pane._paintRaf);
      pane._paintRaf=requestAnimationFrame(()=>{
        pane._paintRaf=0;
        if(!pane.isConnected||pane.dataset.url!==it.url)return;
        paint();
        deckMediaTipAvatarLoad(it.url);
        Promise.resolve(deckMediaTipFetch(it.url,{facts:true})).then(paint).catch(()=>{});
      });
    }
    function ppPatchRowThumb(row,thumb){
      if(!row||!thumb||!/^(https?:|data:image\/)/.test(thumb))return;
      let im=row.querySelector('img');
      if(!im){
        im=document.createElement('img');im.alt='';im.loading='lazy';im.onerror=()=>im.remove();
        const cb=row.querySelector('[data-preview-select]');
        if(cb)cb.after(im);else row.prepend(im);
      }
      if(im.getAttribute('src')!==thumb)im.src=thumb;
    }
    function ppPaint(head,tip){
      const list=tip.querySelector('.section-preview-items');
      if(!list){ppClose();return;}
      const items=ppItems(head);
      if(!items.length){ppClose();return;}
      const oldPane=tip.querySelector('.section-video-preview'),resetPane=!oldPane||!items.some(it=>it.url===oldPane.dataset.url);
      const box=DeckWindowedList.owner(head)||head.parentElement,key=head.dataset.lgKey||'',name=head.querySelector('.lg-name')?.textContent||'Group';
      list.setAttribute('aria-label',name+': '+items.length+' items. Scroll to browse all.');
      // The card's own heading carries the section count ("YouTube · 3 items").
      const heading=tip.querySelector('.tip-h');
      if(heading){const was=heading.textContent||'',now=was.replace(/ · \d+ items?$/, ' · '+items.length+(items.length===1?' item':' items'));if(now!==was)heading.textContent=now;}
      const thumbByUrl=new Map();
      items.forEach(it=>{if(it.thumb&&/^(https?:|data:image\/)/.test(it.thumb))thumbByUrl.set(it.url,it.thumb);});
      const signature=JSON.stringify(items.map(it=>[it.url,it.label,it.thumb]));
      const coreSignature=JSON.stringify(items.map(it=>[it.url,it.label]));
      if(list._coreSignature===coreSignature&&list._key===key&&list._box===box){
        // Only thumbnails changed: patch img srcs in place across both mounted
        // and offscreen windowed rows instead of rebuilding the whole preview.
        list._thumbByUrl=thumbByUrl;
        for(const row of DeckWindowedList.children(list)){
          if(!row.matches?.('.section-preview-row'))continue;
          ppPatchRowThumb(row,thumbByUrl.get(row.dataset.url));
        }
        list._signature=signature;
        if(oldPane&&oldPane.dataset.url)ppMetadataPaint(oldPane);
        return;
      }
      list._coreSignature=coreSignature;
      list._thumbByUrl=thumbByUrl;
      DeckWindowedList.restore(list);
      const same=list._key===key&&list._box===box,scroll=same?list.scrollTop:0;
      const focusAfter=list._focusAfter;list._focusAfter=null;
      const active=document.activeElement;
      const held=active&&list.contains(active)?{url:active.closest('.section-preview-row')?.dataset.url||'',cls:active.classList.contains('section-preview-queue')?'section-preview-queue':'section-preview-play'}:null;
      const fragment=document.createDocumentFragment();
      if(PP.artwork)PP.artwork.disconnect();
      PP.artwork=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){PP.artwork?.unobserve(entry.target);const url=entry.target.dataset.url;if(DECK_CHANNEL_KINDS[parseUrl(url)?.kind])Promise.resolve(deckMediaTipFetch(url,{facts:true})).catch(()=>{});}}, {root:list});
      items.forEach((it,index)=>{
        const row=document.createElement('div');row.className='section-preview-row';row.dataset.url=it.url;row.setAttribute('role','listitem');row.setAttribute('aria-posinset',String(index+1));row.setAttribute('aria-setsize',String(items.length));
        row.dataset.dragUrl=it.url;row.draggable=true;
        row.addEventListener('dragstart',e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('text/uri-list',it.url);e.dataTransfer.setData('text/plain',it.url);e.dataTransfer.setData('application/x-deck-url',it.url);e.stopPropagation();});
        const preview=()=>ppMetadata(tip,it,row);
        row.addEventListener('pointerenter',preview);row.addEventListener('focusin',preview);
        const thumb=it.thumb;if(thumb&&/^(https?:|data:image\/)/.test(thumb)){const im=document.createElement('img');im.src=thumb;im.alt='';im.loading='lazy';im.onerror=()=>im.remove();row.append(im);}
        const play=document.createElement('button');play.type='button';play.className='section-preview-play';play.textContent=it.label;play.title=it.label+' - Play in focused slot';play.setAttribute('aria-label','Play '+it.label+' in focused slot');play.onclick=e=>{e.stopPropagation();loadUrl(it.url,activeSlot);};
        const queue=document.createElement('button');queue.type='button';queue.className='section-preview-queue';queue.dataset.url=it.url;queue.dataset.label=it.label;
        const sync=()=>sectionQueuePaint(queue);sync();
        queue.addEventListener('pointerenter',()=>sectionQueuePaint(queue,'hot'));
        queue.addEventListener('pointerleave',sync);
        queue.addEventListener('focus',()=>sectionQueuePaint(queue,'hot'));
        queue.addEventListener('blur',sync);
        queue.onclick=e=>{e.stopPropagation();const host=queue.closest('.section-preview-items');if(host)host._focusAfter={url:it.url};sectionQueuePaint(queue,'hot');deckQueueToggle(it.url,it.label);sync();};row.append(play,queue);fragment.append(row);PP.artwork.observe(row);
      });
      list.replaceChildren(fragment);list._source=head;list._key=key;list._box=box;list._signature=signature;list.scrollTop=scroll;
      if(resetPane)ppMetadata(tip,items[0]);
      else ppMetadata(tip,items.find(it=>it.url===oldPane.dataset.url));
      if(focusAfter){const row=Array.from(list.querySelectorAll('.section-preview-row')).find(r=>r.dataset.url===focusAfter.url);(row?.querySelector('.section-preview-queue')||list).focus({preventScroll:true});}
      else if(held){const row=Array.from(list.querySelectorAll('.section-preview-row')).find(r=>r.dataset.url===held.url);const target=row?.querySelector('.'+held.cls);(target||list).focus({preventScroll:true});}
      DeckWindowedList.mount(list);
      document.dispatchEvent(new CustomEvent('deck-tooltip-ready',{detail:{source:head}}));
      // The shared tooltip positions/reveals its card after this event returns.
      // Retry on the next frame when the first-open geometry is available.
      requestAnimationFrame(()=>{if(list.isConnected&&tip.classList.contains('show'))DeckWindowedList.mount(list);});
    }
    function ppFollow(head,tip){
      PP.head=head;PP.box=head?(DeckWindowedList.owner(head)||head.parentElement):null;PP.key=head?(head.dataset.lgKey||''):'';
      if(!PP.obs)PP.obs=new MutationObserver(ppSoon);
      PP.obs.disconnect();
      if(PP.box)PP.obs.observe(PP.box,{childList:true});
    }
    document.addEventListener('deck-tooltip-shown',event=>{
      const head=event.detail.source,tip=document.getElementById('deckFloatTip');if(!head?.classList.contains('lg-head')||!head._lgItems?.length){tip?.classList.remove('section-preview');ppStop();return;}
      if(!tip)return;
      tip.classList.add('has-rows','section-preview');tip.querySelector('.tip-list')?.remove();
      let list=tip.querySelector('.section-preview-items');if(!list){list=document.createElement('div');list.className='section-preview-items';list.tabIndex=0;list.setAttribute('role','list');list.addEventListener('keydown',event=>{if(!event.altKey&&!event.metaKey&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))event.stopPropagation();});tip.querySelector('.tip-h')?.after(list);}
      ppFollow(head,tip);ppPaint(head,tip);
    });
    window.addEventListener('deck-media-info',event=>{const tip=document.querySelector('#deckFloatTip.show.section-preview'),pane=tip?.querySelector('.section-video-preview');if(!tip)return;if(pane&&event.detail?.urls?.some(url=>deckVinfoKey(url)===deckVinfoKey(pane.dataset.url)))ppMetadataPaint(pane);if(event.detail?.urls?.some(url=>DeckPreviewTools.items(PP.head).some(item=>deckVinfoKey(item.url)===deckVinfoKey(url))))ppSoon();});
    window.addEventListener('deck-watch-changed',event=>{const tip=document.querySelector('#deckFloatTip.show.section-preview'),pane=tip?.querySelector('.section-video-preview');if(!tip||!pane||!pane.dataset.url)return;const det=event?.detail||{};if(det.all||(Array.isArray(det.urls)&&det.urls.some(url=>deckVinfoKey(url)===deckVinfoKey(pane.dataset.url))))ppMetadataPaint(pane);});
    deckHook('saveQueue','219-preview-queue-state',(next,args)=>{const r=next(args);for(const b of document.querySelectorAll('.section-preview-queue'))sectionQueuePaint(b);return r;});
    document.addEventListener('deck-windowed-mounted',event=>{const host=event.detail?.host;if(!host?.matches('.section-preview-items'))return;const thumbs=host._thumbByUrl;for(const row of event.detail.nodes){row.querySelectorAll('.section-preview-queue').forEach(button=>sectionQueuePaint(button));if(thumbs&&row.matches?.('.section-preview-row'))ppPatchRowThumb(row,thumbs.get(row.dataset.url));}});
    window.DeckPreviewTools={items:ppItems};
    window.addEventListener('deck-collections-changed',ppSoon);
    Object.assign(window.__deck25,{themeHoverPaint:paint,themeRecent:recent});
  })();

  }, ["library","queue","related"]);
  DeckStartup.expose("preview-tools", window.__deck25, ["themeHoverPaint","themeRecent"]);
