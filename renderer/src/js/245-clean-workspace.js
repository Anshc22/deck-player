  // Familiar data and actions, with direct navigation instead of more chrome.
  (function(){
    const header=document.querySelector('.deck>header')||document.querySelector('#deckTitlebar>header');
    if(header&&!deckIsPanelWindow?.()&&!document.body.classList.contains('panelwin')){
      const search=document.createElement('button');search.type='button';search.id='deckQuickSearch';search.className='ux-command-search';search.setAttribute('data-no-action-icon','');search.setAttribute('aria-label','Search commands and saved media');search.setAttribute('data-sc-id','palette');search.setAttribute('data-sc-base','Search commands and saved media');const pk=typeof deckShortcutKey==='function'?deckShortcutKey('palette'):'Ctrl+K';search.title=typeof deckShortcutTitle==='function'?deckShortcutTitle('Search commands and saved media','palette'):'Search commands and saved media (Ctrl+K)';search.innerHTML=deckIcon('search')+'<span>Search or jump…</span><kbd data-sc-kbd="palette">'+escHtml(pk.replace(/\+/g,' '))+'</kbd>';search.onclick=()=>openPalette();header.querySelector('.brand')?.after(search);if(typeof hdrFitSoon==='function')hdrFitSoon();
    }
    function clearable(id,label){
      const input=document.getElementById(id);if(!input||input.parentElement.querySelector('[data-clear-search="'+id+'"]'))return;
      const button=document.createElement('button');button.type='button';button.className='ux-search-clear';button.dataset.clearSearch=id;button.setAttribute('aria-label','Clear '+label);button.title='Clear '+label;button.innerHTML=deckIcon('x');input.after(button);
      const sync=()=>{button.hidden=!input.value;};button.onclick=()=>{input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();sync();};input.addEventListener('input',sync);sync();
      return sync;
    }
    const settingsClear=clearable('settingsSearch','settings search');clearable('librarySearch','library search');
    const settings=document.getElementById('settingsModal');if(settings)new MutationObserver(()=>{if(settings.classList.contains('open'))settingsClear?.();}).observe(settings,{attributes:true,attributeFilter:['class']});
    DeckStartup.register('library-navigation',function(){
    const library=document.getElementById('library'),body=document.getElementById('libraryBody');if(!library||!body||!DeckPanelRuntime.owns('favorites'))return;
    const sections=[['all','All sections',null],['favorites','Favorites','favReel'],['continue','Continue','continueReel'],['later','Watch later','wlReel'],['playlists','Playlists','plReel'],['recent','Recent','reel']];
    const storageKey='deck_library_scope_v1'+(document.body.classList.contains('panel-library')?':panel':''),nav=document.createElement('nav');nav.className='ux-library-nav';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Library sections');
    let scope='all';try{const saved=localStorage.getItem(storageKey);if(sections.some(s=>s[0]===saved))scope=saved;} catch (_e) { deckDebugCatch('245-clean-workspace', _e); }
    const empty=document.createElement('div');empty.className='ux-library-empty';empty.hidden=true;empty.innerHTML='<span></span><button type="button">Show all sections</button>';empty.querySelector('button').onclick=()=>choose('all');
    const bar=document.createElement('div');bar.className='ux-library-bar';body.before(bar,empty);bar.append(nav);const arrange=library.querySelector('.du-library-tools');if(arrange){arrange.setAttribute('role','group');arrange.setAttribute('aria-label','Library sort and view');bar.append(arrange);}body.setAttribute('role','tabpanel');let scheduled=0;
    function paint(){scheduled=0;library.dataset.libraryScope=scope;const target=sections.find(s=>s[0]===scope);body.querySelectorAll(':scope>.reel').forEach(reel=>reel.toggleAttribute('data-ux-library-active',scope==='all'||reel.id===target[2]));nav.querySelectorAll('button').forEach(button=>{const on=button.dataset.libraryScope===scope;button.setAttribute('aria-selected',String(on));button.tabIndex=on?0:-1;});body.setAttribute('aria-labelledby','libraryScope-'+scope);const reel=target[2]&&document.getElementById(target[2]);empty.hidden=scope==='all'||!!reel?.querySelector('.chip,.continue-card,.pl-card,.pl-tile');empty.querySelector('span').textContent='No items in '+target[1].toLowerCase()+' yet.';}
    function soon(){if(!scheduled)scheduled=requestAnimationFrame(paint);}
    function choose(next){scope=next;try{localStorage.setItem(storageKey,scope);} catch (_e) { deckDebugCatch('245-clean-workspace', _e); }paint();library.scrollTop=0;body.scrollTop=0;const reel=sections.find(s=>s[0]===scope)?.[2],target=reel&&document.getElementById(reel);if(target?.classList.contains('reel-collapsed'))target.querySelector('.reel-label')?.click();}
    for(const [key,label]of sections){const b=document.createElement('button');b.type='button';b.id='libraryScope-'+key;b.dataset.libraryScope=key;b.textContent=label;b.setAttribute('role','tab');b.setAttribute('aria-controls','libraryBody');b.onclick=()=>choose(key);nav.append(b);}
    nav.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const buttons=[...nav.querySelectorAll('button')],at=buttons.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(at+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;choose(buttons[next].dataset.libraryScope);buttons[next].focus({preventScroll:true});buttons[next].scrollIntoView({block:'nearest',inline:'nearest'});};
    const rows=new MutationObserver(soon);for(const id of ['favChips','continueList','wlList','plList','chips']){const list=document.getElementById(id);if(list)rows.observe(list,{childList:true});}
    const head=library.querySelector('.library-head');
    function stickySize(){
      const headHeight=head?.getBoundingClientRect().height||0,barHeight=bar.getBoundingClientRect().height;
      const value=headHeight+'px';if(library.style.getPropertyValue('--ux-library-head-height')!==value)library.style.setProperty('--ux-library-head-height',value);
      const controls=(headHeight+barHeight)+'px';if(library.style.getPropertyValue('--ux-library-controls-height')!==controls)library.style.setProperty('--ux-library-controls-height',controls);
      // A detached/body-scrolling Library keeps its controls outside the
      // results scroller; the main Library shares one viewport with them.
      let scroller=body;while(scroller&&!/auto|scroll|hidden/.test(getComputedStyle(scroller).overflowY))scroller=scroller.parentElement;
      const top=(scroller===library?headHeight+barHeight:0)+'px';if(body.style.getPropertyValue('--library-sticky-top')!==top)body.style.setProperty('--library-sticky-top',top);
    }
    if(typeof ResizeObserver==='function'){const sizes=new ResizeObserver(stickySize);[head,bar,body,library].filter(Boolean).forEach(el=>sizes.observe(el));}stickySize();
    paint();Object.assign(window.__deck25,{libraryScope:next=>{if(next&&sections.some(s=>s[0]===next))choose(next);return scope;}});
    },['library']);
    if(DeckPanelRuntime.policy(location.search).owns('favorites'))DeckStartup.expose('library-navigation',window.__deck25,['libraryScope']);
  })();
