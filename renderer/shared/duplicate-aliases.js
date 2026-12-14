(function(root){
  'use strict';
  function mapTime(time,sourceOffset=0,targetOffset=0,duration=0){if(![time,sourceOffset,targetOffset].every(Number.isFinite))return null;const target=time-sourceOffset+targetOffset;return target<0||duration>0&&target>=duration?null:target;}
  function offsets(keys,values={}){if(keys.length<2)throw Error('Choose at least two copies.');const out={};for(const [index,key]of keys.entries()){const n=index===0?0:Number(values[key]??0);if(!Number.isFinite(n)||Math.abs(n)>86400)throw Error('Offsets must be within 24 hours.');out[key]=n;}return out;}
  const rejection=urls=>JSON.stringify([...new Set(urls)].sort());
  const api={mapTime,offsets,rejection};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDuplicateAliases=api;
})(typeof globalThis!=='undefined'?globalThis:this);
