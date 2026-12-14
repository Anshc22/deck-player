(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckChapterPosition=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function clamp(position,width,height,viewport){return {x:Math.max(0,Math.min(Math.max(0,viewport.width-width),Number(position?.x)||0)),y:Math.max(0,Math.min(Math.max(0,viewport.height-height),Number(position?.y)||0))};}
  return {clamp};
});
