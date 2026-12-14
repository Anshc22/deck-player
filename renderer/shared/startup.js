(function(root){
  'use strict';
  const jobs=new Map(),phases=[{name:'document',at:performance.now()}],secondary=new URLSearchParams(location.search).get('deckwindow')==='panel';
  let idle=0,ready=false,closed=false;
  function mark(name){phases.push({name,at:performance.now()});}
  function ensure(id){const job=jobs.get(id);if(!job||job.state!=='waiting')return;job.state='running';const start=performance.now();try{root.DeckStartup.beforeEnsure?.();job.run();job.state='ready';}catch(error){job.state='failed';console.warn('[Deck startup] '+id,error);}finally{root.DeckStartup.afterEnsure?.();}job.ms=performance.now()-start;}
  function drain(){idle=0;if(closed)return;const next=[...jobs.values()].find(job=>job.state==='waiting'&&(!secondary||job.panels.includes(new URLSearchParams(location.search).get('panel'))));if(next)ensure(next.id);if([...jobs.values()].some(job=>job.state==='waiting'&&(!secondary||job.panels.includes(new URLSearchParams(location.search).get('panel')))))schedule();}
  function schedule(){if(idle||closed)return;idle=setTimeout(()=>{idle=0;if(root.requestIdleCallback)idle=root.requestIdleCallback(drain,{timeout:1000});else drain();},0);}
  function register(id,run,panels=[]){jobs.set(id,{id,run,panels,state:'waiting',ms:0});if(ready)schedule();}
  function all(){for(const id of jobs.keys())ensure(id);}
  // Capture runs before application actions, so deferred menu/settings hooks
  // are installed before the original action reads them.
  const action=event=>{if(event.target.closest?.('#settingsBtn,#settingsModal,#moreMenu,#moreBtn,#palette,#paletteModal,#paletteBtn'))all();};
  document.addEventListener('pointerdown',action,true);document.addEventListener('click',action,true);
  document.addEventListener('pointerover',event=>{if(event.target.closest?.('.lg-head,.fav-group-label,#favChips,.section-preview'))ensure('preview-tools');},{capture:true,passive:true});
  document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||/^F\d+$/.test(event.key)||event.key.length===1&&!event.target.matches?.('input,textarea,[contenteditable="true"]'))all();},true);
  function expose(id,target,names){for(const name of names)if(!target[name]){const proxy=function(){ensure(id);if(target[name]===proxy)throw Error('Tool could not load: '+id);return target[name].apply(this,arguments);};target[name]=proxy;}}
  root.DeckStartup={register,ensure,all,expose,mark,ready(){if(ready)return;ready=true;mark('first-usable-frame');schedule();},stats:()=>({secondary,ready,phases:phases.slice(),features:[...jobs.values()].map(({id,state,ms})=>({id,state,ms}))})};
  root.addEventListener('pagehide',()=>{closed=true;clearTimeout(idle);root.cancelIdleCallback?.(idle);jobs.clear();},{once:true});
})(window);
