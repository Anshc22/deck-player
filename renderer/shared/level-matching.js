(function(root){
  'use strict';
  function targetGain({loudness,target=-16,seconds=0,current=0,elapsed=.1,initial=false}){
    if(!Number.isFinite(loudness)||loudness < -65)return {gain:initial?0:current,ready:false};
    const desired=Math.max(-18,Math.min(seconds>=10?3:0,target-loudness));
    if(initial)return {gain:Math.min(0,desired),ready:false};
    const step=Math.max(-1*Math.min(1,elapsed),Math.min(.25*Math.min(1,elapsed),desired-current));
    return {gain:current+step,ready:seconds>=10,target:desired};
  }
  function routeDecision(wanted,available,policy='pause'){const missing=!!wanted&&wanted!=='default'&&!available.includes(wanted);return {missing,pause:missing&&policy!=='default',fallback:missing?'default':wanted||'default',wanted:wanted||'default'};}
  const api={targetGain,routeDecision};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckLevelMatching=api;
})(typeof globalThis!=='undefined'?globalThis:this);
