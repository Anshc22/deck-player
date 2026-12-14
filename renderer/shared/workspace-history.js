(function(root){
  'use strict';
  const clone=value=>JSON.parse(JSON.stringify(value));
  function signature(snapshot){return JSON.stringify({layoutCount:snapshot.layoutCount,autoFit:snapshot.autoFit,slots:snapshot.slots,ws:snapshot.ws});}
  function difference(before,after){const a=(before?.slots||[]).filter(Boolean),b=(after?.slots||[]).filter(Boolean),left=new Set(a.map(s=>s.url)),right=new Set(b.map(s=>s.url));return {added:b.filter(s=>!left.has(s.url)).map(s=>s.label||s.url),removed:a.filter(s=>!right.has(s.url)).map(s=>s.label||s.url),layout:before?.layoutCount!==after?.layoutCount||JSON.stringify(before?.ws)!==JSON.stringify(after?.ws),controls:JSON.stringify(a)!==JSON.stringify(b)};}
  function append(entries,snapshot,label,now=Date.now()){
    if(!snapshot||!Array.isArray(snapshot.slots))throw Error('A workspace snapshot is required.');const next=entries.filter(e=>e&&e.snapshot&&Array.isArray(e.snapshot.slots));
    if(!label&&next.length&&signature(next.at(-1).snapshot)===signature(snapshot))return next;
    next.push({id:String(now)+'-'+Math.random().toString(36).slice(2,9),at:now,label:String(label||'Automatic checkpoint').slice(0,100),snapshot:clone(snapshot)});let kept=next.slice(-20);while(JSON.stringify(kept).length>1500000&&kept.length>1)kept.shift();return kept;
  }
  const api={signature,difference,append};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckWorkspaceRevisions=api;
})(typeof globalThis!=='undefined'?globalThis:this);
