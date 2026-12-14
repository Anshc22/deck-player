(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckHistoryOrder=api;})(globalThis,function(){
 'use strict';
 const stamp=value=>{const n=typeof value==='number'?value:Date.parse(value||'');return Number.isFinite(n)&&n>0?n:0;};
 function sort(rows,mode='viewed'){
  const date=r=>stamp(mode==='uploaded'?r.uploadedAt:r.viewedAt||r.last);
  return rows.slice().sort((a,b)=>{
   if(mode==='time')return (b.ms||0)-(a.ms||0)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last);
   if(mode==='name')return String(a.name||a.title||'').localeCompare(String(b.name||b.title||''));
   if(mode==='streams')return (b.streams?.size||0)-(a.streams?.size||0)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last);
   return date(b)-date(a)||stamp(b.viewedAt||b.last)-stamp(a.viewedAt||a.last)||String(a.key||'').localeCompare(String(b.key||''));
  });
 }
 return {sort,stamp};
});
