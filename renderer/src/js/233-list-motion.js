  // Content changes animate once, after grouping and row decorators settle.
  // No delay or extra rows are introduced into the queue's playback model.
  const deckMotionLists=new Map();
  const deckListSurface=DECK25_SECONDARY||deckPipModePage()?(deckIsPanelWindow()?deckPanelParams().panel:'none'):'main';
  function deckMotionOwnsList(name){
    if(deckListSurface==='main')return true;
    if(deckListSurface==='library')return name!=='queue'&&name!=='upnext';
    return deckListSurface==='queue'&&name==='queue'||deckListSurface==='related'&&name==='upnext';
  }
  const deckMotionUrl=u=>String(u||'').replace(/^yt:([\w-]+)$/,'https://www.youtube.com/watch?v=$1');
  function deckMotionList(name,id,selector,key,keys){
    if(!deckMotionOwnsList(name))return null;
    const container=document.getElementById(id);if(!container)return null;
    const list=DeckListMotion.createList({name,container,selector,key,keys,isActive:()=>!deckAppHidden});deckMotionLists.set(name,list);return list;
  }
  function deckMotionWrap(fn,list,name){return function(){if(!deckMotionOwnsList(name))return;list?.prepare();try{return fn.apply(this,arguments);}finally{list?.finish();}};}
  const queueMotion=deckMotionList('queue','queueList',':scope > .queue-item',row=>row._motionKey,()=>queueMotionKeys.update(ytQueue));
  deckHook('renderQueue','233-queue-motion',(next,args)=>{if(!deckMotionOwnsList('queue'))return;queueMotion?.prepare();try{return next(args);}finally{queueMotion?.finish();}},{order:-1000000});
  const favMotion=deckMotionList('favorites','favChips','.chip[data-url]',row=>row.dataset.url,()=>favorites.map(it=>it.url));
  renderFavorites=deckMotionWrap(renderFavorites,favMotion,'favorites');
  const deckMotionFavPaint=lgFavPaint;
  lgFavPaint=function(){if(!deckMotionOwnsList('favorites'))return;favMotion?.cancel();return deckMotionFavPaint.apply(this,arguments);};
  const recentMotion=deckMotionList('recent','chips',':scope > .chip[data-url]',row=>row.dataset.url,()=>recent.map(it=>it.url));
  renderChips=deckMotionWrap(renderChips,recentMotion,'recent');
  const wlMotion=deckMotionList('watchlater','wlList',':scope > .continue-card',row=>row._motionKey,()=>watchLater.map(it=>it.url));
  renderWL=deckMotionWrap(renderWL,wlMotion,'watchlater');
  const continueMotion=deckMotionList('continue','continueList',':scope > .continue-card',row=>deckMotionUrl(row.dataset.tipUrl||row.dataset.dragUrl),()=>continueRailItems(deckWatchSnapshot()).map(it=>deckMotionUrl(it.r.u||it.url)));
  renderContinue=deckMotionWrap(renderContinue,continueMotion,'continue');
  const deckMotionGroupApply=lgApply;
  lgApply=function(id,options){if(!deckMotionOwnsList(id))return;const input=lgInput(id);if(!input)return;if(lgCurrent(input)){lgMaintain(input,options);return false;}const list=deckMotionLists.get(id);list?.cancel();return deckMotionGroupApply.call(this,id,options,input);};
  window.addEventListener('pagehide',()=>deckMotionLists.forEach(list=>list.dispose()),{once:true});
  Object.assign(window.__deck25,{listMotionStats:()=>Object.fromEntries([...deckMotionLists].map(([name,list])=>[name,list.stats()]))});
