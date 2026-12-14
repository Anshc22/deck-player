(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckGroupRules=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const fold=value=>String(value).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  function label(value){if(typeof value!=='string')throw Error('Enter a category name.');const text=value.normalize('NFKC').replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();if(!text||text.length>90||text.includes('>'))throw Error('Use category names of 1–90 characters; > separates path levels.');return text;}
  function path(value){if(!Array.isArray(value)||!value.length||value.length>5)throw Error('Choose a category path with 1–5 levels.');return value.map(label);}
  const key=value=>JSON.stringify(value.map(fold));
  const starts=(value,prefix)=>value.length>=prefix.length&&prefix.every((part,index)=>fold(part)===fold(value[index]));
  const record=()=>Object.create(null);
  function normalize(raw){
    if(raw==null)return {version:1,revision:0,assignments:record(),aliases:record(),redirects:[],groups:[]};
    if(!raw||raw.version!==1||!Number.isSafeInteger(raw.revision)||raw.revision<0)throw Error('Saved categories need a compatible Deck version.');
    const state={version:1,revision:raw.revision,assignments:record(),aliases:record(),redirects:[],groups:[]};
    for(const [id,item]of Object.entries(raw.assignments||{})){if(!id||id.length>2000||!item||!Number.isSafeInteger(item.revision)||item.revision<0)throw Error('Saved category assignments are invalid.');state.assignments[id]={path:path(item.path),locked:item.locked!==false,revision:item.revision};if(typeof item.url==='string'&&/^(https?:|file:|blob:)/i.test(item.url))state.assignments[id].url=item.url.slice(0,4096);if(typeof item.title==='string')state.assignments[id].title=item.title.replace(/[\u0000-\u001f]/g,' ').slice(0,240);}
    for(const [alias,target]of Object.entries(raw.aliases||{}))state.aliases[fold(label(alias))]=label(target);
    state.redirects=(raw.redirects||[]).map(rule=>({from:path(rule.from),to:path(rule.to)}));
    const seen=new Set();for(const entry of raw.groups||[]){const p=path(entry),id=key(p);if(!seen.has(id)){seen.add(id);state.groups.push(p);}}
    if(Object.keys(state.assignments).length>50000||Object.keys(state.aliases).length>1000||state.redirects.length>1000||state.groups.length>2000)throw Error('Category storage limit reached. Remove unused rules before adding more.');
    return state;
  }
  function aliasLabel(state,value){let current=label(value);const seen=new Set();for(let i=0;i<=1000;i++){const id=fold(current),next=state.aliases[id];if(!next)return current;if(seen.has(id))throw Error('These aliases form a cycle.');seen.add(id);if(fold(next)===id)return next;current=next;}throw Error('Too many linked aliases.');}
  const prepared=new WeakMap();
  function rulesFor(state){let cached=prepared.get(state);if(!cached||cached.source!==state.redirects){cached={source:state.redirects,rules:state.redirects.map(rule=>({from:rule.from.map(part=>aliasLabel(state,part)),to:rule.to.map(part=>aliasLabel(state,part))})).sort((a,b)=>b.from.length-a.from.length)};prepared.set(state,cached);}return cached.rules;}
  function resolve(state,value){
    if(!value?.length)return [];let current=path(value).map(part=>aliasLabel(state,part));const seen=new Set();
    for(let i=0;i<=1000;i++){
      const id=key(current);if(seen.has(id))throw Error('These category merges form a cycle.');seen.add(id);
      const rule=rulesFor(state).find(rule=>starts(current,rule.from));
      if(!rule)return current;
      const next=[...rule.to,...current.slice(rule.from.length)].map(part=>aliasLabel(state,part));
      if(next.length>5)throw Error('This change would exceed five category levels.');
      if(key(next)===id)return next;current=next;
    }throw Error('Too many linked category merges.');
  }
  function manual(state,id,profileRevision=0){const item=state.assignments[id];return item&&(item.locked||item.revision>Number(profileRevision||0))?item:null;}
  function effective(state,id,automatic=[],profileRevision=0){const item=manual(state,id,profileRevision);return resolve(state,item?.path||automatic);}
  function register(state,value){const p=resolve(state,path(value));if(!state.groups.some(group=>key(resolve(state,group))===key(p)))state.groups.push(p);return p;}
  function apply(raw,command){
    const state=normalize(raw),before=JSON.stringify(state),revision=state.revision+1;
    if(command.expectedRevision!=null&&command.expectedRevision!==state.revision)throw Error('Categories changed in another window. Refresh this review and try again.');
    const ids=()=>{const values=[...new Set(command.keys||[])];if(!values.length||values.some(id=>typeof id!=='string'||!id||id.length>2000))throw Error('Select at least one media item.');return values;};
    switch(command.type){
      case 'create':register(state,command.path);break;
      case 'assign':case 'split':{
        const destination=register(state,command.path);
        if(command.type==='split'&&command.from&&key(resolve(state,command.from))===key(destination))throw Error('Choose a different destination for the split.');
        for(const id of ids()){const old=state.assignments[id];if(!old||key(old.path)!==key(destination)||old.locked!==(command.locked!==false))state.assignments[id]={...old,...(command.items?.[id]||{}),path:destination.slice(),locked:command.locked!==false,revision};}break;
      }
      case 'lock':{
        for(const id of ids()){const old=state.assignments[id],p=command.paths?.[id]||old?.path;if(!p?.length)throw Error('Assign a category before locking it.');state.assignments[id]={...old,path:register(state,p),locked:command.locked!==false,revision};}break;
      }
      case 'automatic':for(const id of ids())delete state.assignments[id];break;
      case 'alias':{
        const from=label(command.alias),to=label(command.target);state.aliases[fold(from)]=to;
        for(const entry of Object.keys(state.aliases))aliasLabel(state,entry);
        for(const rule of state.redirects)resolve(state,rule.from);break;
      }
      case 'unalias':delete state.aliases[fold(label(command.alias))];break;
      case 'merge':{
        const from=resolve(state,path(command.from)),to=resolve(state,path(command.to));
        if(key(from)===key(to))throw Error('Choose two different categories.');
        if(starts(to,from))throw Error('A category cannot merge into one of its own subcategories.');
        // Existing locks follow this explicit edit, keeping their lock state.
        for(const [id,item]of Object.entries(state.assignments)){const p=resolve(state,item.path);if(starts(p,from)){const moved=[...to,...p.slice(from.length)];path(moved);state.assignments[id]={...item,path:moved};}}
        const oldGroups=state.groups.map(group=>resolve(state,group));
        state.redirects=state.redirects.filter(rule=>key(rule.from)!==key(from));state.redirects.push({from,to});
        register(state,to);for(const p of [...oldGroups,from,...Object.values(state.assignments).map(item=>item.path)])resolve(state,p);break;
      }
      case 'restore':{
        const restored=normalize(command.snapshot);
        Object.assign(state,restored);break;
      }
      default:throw Error('Unknown category action.');
    }
    if(JSON.stringify({...state,revision:raw?.revision||0})===before)return {state,changed:false};
    state.revision=revision;const validated=normalize(state);
    // Validate every saved destination after alias/merge changes, including
    // branches not represented by the currently filtered list.
    for(const p of [...validated.groups,...Object.values(validated.assignments).map(item=>item.path)])resolve(validated,p);
    return {state:validated,changed:true};
  }
  const STORAGE_KEY='deck_group_rules_v1';
  function createStore({storage,locks,notify=()=>{}}){
    let cached=null;
    const fresh=()=>normalize(JSON.parse(storage.getItem(STORAGE_KEY)||'null'));
    return {read(){return cached||(cached=fresh());},refresh(){return cached=fresh();},async commit(command){
      if(!locks?.request)throw Error('Category editing needs the desktop runtime. Restart Deck and try again.');
      return locks.request(STORAGE_KEY,()=>{const previous=fresh(),result=apply(previous,command);if(result.changed){const text=JSON.stringify(result.state);if(new TextEncoder().encode(text).byteLength>4*1024*1024)throw Error('Category storage is full. Remove unused rules and try again.');storage.setItem(STORAGE_KEY,text);cached=result.state;try{notify(result.state);}catch(_){}}else cached=result.state;return {...result,previous};});
    }};
  }
  return {STORAGE_KEY,createStore,fold,label,path,key,starts,normalize,aliasLabel,resolve,manual,effective,apply};
});
