(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckInspection=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function history({limit=40,key=entry=>entry.id,weight=()=>1,budget=Infinity}={}){
    const entries=[];let index=-1;
    function trim(){let size=entries.reduce((sum,entry)=>sum+weight(entry),0);while(entries.length>1&&(entries.length>limit||size>budget)){const at=index>0?0:entries.length-1;size-=weight(entries.splice(at,1)[0]);if(at<index)index--;}}
    return {
      push(entry){if(!entry||key(entry)==null)throw Error('Choose an item to inspect.');if(index>=0&&key(entries[index])===key(entry)){entries[index]=entry;trim();return entry;}entries.splice(index+1);entries.push(entry);index=entries.length-1;trim();return entry;},
      replace(entry){if(index>=0){entries[index]=entry;trim();}return entry;},
      truncate(){entries.splice(index+1);},
      go(delta){const next=index+delta;if(next<0||next>=entries.length)return null;index=next;return entries[index];},
      current:()=>entries[index]||null,
      state:()=>({index,length:entries.length,back:index>0,forward:index>=0&&index<entries.length-1}),
      clear(){entries.length=0;index=-1;}
    };
  }
  function remove(items,keys,{key=item=>item.url,index=0}={}){
    const selected=new Set(keys),kept=[],removed=[];let before=0;
    items.forEach((item,at)=>{if(selected.has(key(item))){removed.push({at,item});if(at<index)before++;}else kept.push(item);});
    return {items:kept,index:Math.max(0,Math.min(kept.length-1,index-before)),removed,changed:removed.length>0};
  }
  function selection(items,selected,key=item=>item.key||item.url){const present=new Set(items.map(key));return new Set([...selected].filter(id=>present.has(id)));}
  return {history,remove,selection};
});
