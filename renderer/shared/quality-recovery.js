(function(root){
  'use strict';
  function ceiling(value,manual){const configured=Number(value),chosen=Number(manual);return Math.min([configured,chosen].filter(n=>Number.isFinite(n)&&n>=144).reduce((a,b)=>Math.min(a,b),1080),4320);}
  function advance(state,{now,healthy,problem=false,stableSeconds=45}){
    const next={...state};if(problem||!healthy){next.since=null;next.reason=problem?'Recent stall or bandwidth pressure':'Waiting for healthy playback';return {...next,ready:false};}
    if(!Number.isFinite(next.since))next.since=now;const remaining=Math.max(0,Math.ceil(Math.max(10,Math.min(300,stableSeconds))*1000-(now-next.since)));
    return {...next,ready:remaining===0,remaining:Math.ceil(remaining/1000),reason:remaining?'Stable playback required for '+Math.ceil(remaining/1000)+' more seconds':'Stable playback; next quality step is ready'};
  }
  const api={ceiling,advance};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckQualityRecovery=api;
})(typeof globalThis!=='undefined'?globalThis:this);
