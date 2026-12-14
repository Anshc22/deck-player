  // Session-only VOD history. It never captures another window or collections.
  const VBN={back:[],forward:[],depth:0,restoring:false,departure:null,workspace:DU.workspace,sequence:0};
  const vbnKeys=['platform','channel','info','tab','range','customFrom','customTo','sort','onlyNew','hideWatched','q','page','items','cont','done','prevVisit','err','seed','selChans','newUploadUrls','searchType','searchState','searchSort','searchRange','searchDur','searchViews','searchFav','searchUnwatched','searchFilter','allFeeds','allErr','live','playlistSource','favOnly','durFilter','viewsMin'];
  function vbnCapture(){
    if(!deckVB.el?.classList.contains('open')||!deckVB._opened&&!deckVB.items?.length&&!deckVB.searchState&&!deckVB.playlistSource)return null;
    const state=Object.fromEntries(vbnKeys.filter(key=>deckVB[key]!==undefined).map(key=>[key,structuredClone(deckVB[key])]));
    return {state,loading:deckVB.loading,quick:VB3.quick,inputs:['.vb-q','.vb-plat','.vb-search-type','.vb-filter'].map(selector=>[selector,deckVB.el.querySelector(selector)?.value]),scroll:['.vb-content','.vb-results','.vb-grid'].map(selector=>[selector,deckVB.el.querySelector(selector)?.scrollTop||0]),label:deckVB.info?.title||deckVB.channel||'Search'};
  }
  function vbnBound(stack){let bytes=0;for(let i=stack.length-1;i>=0;i--){bytes+=JSON.stringify(stack[i]).length*2;if(bytes>4*1024*1024||stack.length-i>16){stack.splice(0,i+1);break;}}}
  function vbnResetWorkspace(){if(VBN.workspace===DU.workspace)return;VBN.workspace=DU.workspace;VBN.back=[];VBN.forward=[];VBN.departure=null;}
  function vbnBefore(){
    vbnResetWorkspace();if(VBN.restoring||VBN.depth)return;
    const snapshot=VBN.departure||vbnCapture();VBN.departure=null;
    if(snapshot){VBN.back.push(snapshot);vbnBound(VBN.back);VBN.forward=[];}vbnPaint();
  }
  function vbnWrap(fn){return function(){vbnBefore();VBN.depth++;try{return fn.apply(this,arguments);}finally{VBN.depth--;vbnPaint();}};}
  function vbnPaint(){
    const root=deckVB.el;if(!root)return;let nav=root.querySelector('.vb-navigation');
    if(!nav){nav=document.createElement('nav');nav.className='vb-navigation';nav.setAttribute('aria-label','VOD browser navigation');
      for(const [cls,label,delta,icon]of [['vb-back','Back',-1,'back'],['vb-forward','Forward',1,'forward']]){const button=document.createElement('button');button.type='button';button.className=cls;button.title=label;button.setAttribute('aria-label',label);button.dataset.keepActionLabel='';button.innerHTML=deckIcon(icon);button.onclick=()=>vbnGo(delta);nav.append(button);}
      root.querySelector('.vb-head').prepend(nav);
    }
    for(const [cls,stack]of [['vb-back',VBN.back],['vb-forward',VBN.forward]]){const button=nav.querySelector('.'+cls);button.disabled=VBN.restoring||!stack.length;button.title=(cls==='vb-back'?'Back':'Forward')+(stack.length?' to '+stack.at(-1).label:'');}
  }
  async function vbnGo(delta){
    vbnResetWorkspace();if(VBN.restoring)return;const source=delta<0?VBN.back:VBN.forward,target=delta<0?VBN.forward:VBN.back;if(!source.length)return;
    const current=vbnCapture(),snapshot=source.pop();if(current){target.push(current);vbnBound(target);}
    const sequence=++VBN.sequence;VBN.restoring=true;
    try{
      vbSearchCancel();deckVB.gen++;vbLiveGen++;clearTimeout(vbRetryTimer);clearTimeout(vbPaintTimer);
      Object.assign(deckVB,structuredClone(snapshot.state),{loading:false,allLoading:false,pressId:null,renderPending:false,retryAt:0,retries:0,_opened:true});
      VB3.quick=snapshot.quick;VB3.mode=false;VB3.sel.clear();deckVB.el.classList.add('open');
      for(const [selector,value]of snapshot.inputs){const input=deckVB.el.querySelector(selector);if(input&&value!==undefined)input.value=value;}
      vbPicks();vbRender();vbRenderLive();vbSavePrefs();
      if(deckVB.searchState){deckVB.searchState.loading=false;vbSearchRender(deckVB.searchState,false);vbResShow(true);}else vbResShow(false);
      if(snapshot.loading&&!deckVB.items.length&&!deckVB.searchState)vbReload();
      else if(deckVB.searchState&&!deckVB.searchState.videos.length&&!deckVB.searchState.channels.length)vbSearch(deckVB.searchState.q,deckVB.searchState.platform);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if(sequence===VBN.sequence)for(const [selector,top]of snapshot.scroll){const host=deckVB.el.querySelector(selector);if(host)host.scrollTop=top;}
    }finally{VBN.restoring=false;vbnPaint();}
  }
  const vbnBuild=vbBuild;vbBuild=function(){const value=vbnBuild.apply(this,arguments);vbnPaint();return value;};
  const vbnRender=vbRender;vbRender=function(){const value=vbnRender.apply(this,arguments);vbnPaint();return value;};
  vbOpenChannel=vbnWrap(vbOpenChannel);vbSearch=vbnWrap(vbSearch);deckYouTubePlaylistOpen=vbnWrap(deckYouTubePlaylistOpen);
  // Capture before existing click handlers clear search results or change tabs.
  document.addEventListener('click',event=>{if(!event.target.closest?.('#vodBrowser .vb-tabs button,#vodBrowser .vb-results,#vodBrowser .vb-grid .vb-ch'))return;if(event.target.closest('#vodBrowser .vb-tabs button')){if(!event.target.closest('button').classList.contains('on'))vbnBefore();return;}VBN.departure=vbnCapture();queueMicrotask(()=>{VBN.departure=null;});},true);
  document.addEventListener('keydown',event=>{if(!deckVB.el?.classList.contains('open')||!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key)||event.target.closest('input,textarea,select,[contenteditable],#deckInspector')||document.querySelector('.modal-backdrop.open,.deck-ctx-menu'))return;event.preventDefault();event.stopImmediatePropagation();vbnGo(event.key==='ArrowLeft'?-1:1);},true);
  Object.assign(window.__deck25,{vodNavigation:()=>({back:VBN.back.length,forward:VBN.forward.length,restoring:VBN.restoring}),vodBack:()=>vbnGo(-1),vodForward:()=>vbnGo(1)});
  window.addEventListener('pagehide',()=>{VBN.sequence++;VBN.back=[];VBN.forward=[];},{once:true});
