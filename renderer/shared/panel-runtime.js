(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckPanelRuntime=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function policy(search=''){
    const q=new URLSearchParams(search),mode=q.get('deckwindow'),panel=mode==='panel'?q.get('panel'):'',secondary=!!mode||q.get('pip')==='1';
    const owns=name=>!secondary||name==='players'&&mode==='wall'||panel==='library'&&['favorites','recent','watchlater','continue','playlists'].includes(name)||panel==='queue'&&name==='queue'||panel==='related'&&name==='upnext';
    return {panel,secondary,owns};
  }
  const current=policy(typeof location==='object'?location.search:''),owns=current.owns;
  // Boot parts install many successive decorators. Paint collections once
  // after installation instead of rebuilding a large Library at each step.
  current.owns=name=>owns(name)&&(!(typeof window==='object'&&window.document)||name==='players'||window.__deckCoreInitialized===true);
  return {...current,policy};
});
