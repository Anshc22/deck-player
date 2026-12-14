(function(root){
  'use strict';
  function seconds(v){
    if(typeof v==='number')return v;
    if(typeof v!=='string')return NaN;
    const p=v.trim().split(':');
    if(!p.length||p.length>3||p.some((part,i)=>!(i===p.length-1?/^\d+(?:\.\d+)?$/:/^\d+$/).test(part))||p.slice(1).some(part=>+part>=60))return NaN;
    return p.reduce((n,x)=>n*60+Number(x),0);
  }
  function normalize(x,i){
    if(!x||typeof x!=='object'||Array.isArray(x))return null;
    const fragments=Array.isArray(x.message?.fragments)?x.message.fragments:[];
    const t=seconds(x.t??x.offset??x.content_offset_seconds??x.timestamp),user=String(x.user||x.author||x.commenter?.display_name||x.commenter?.name||'?'),text=String(x.text||x.message?.body||fragments.map(f=>f?.text||'').join('')||'');
    return Number.isFinite(t)&&t>=0&&text.trim()?{id:'import:'+i,t,user,text:text.slice(0,4000),color:x.color||'',plat:x.plat||''}:null;
  }
  function parse(raw){let source;try{const o=JSON.parse(raw);source=Array.isArray(o)?o:o.comments||o.messages||o.msgs;}catch(_){}
    if(!Array.isArray(source)){source=[];for(const line of String(raw||'').split(/\r?\n/)){const m=line.match(/^\[?(\d+(?::\d{2}){1,2}(?:\.\d+)?)\]?\s+([^:]+):\s*(.+)$/);if(m)source.push({t:seconds(m[1]),user:m[2],text:m[3]});}}
    return source.map(normalize).filter(Boolean).sort((a,b)=>a.t-b.t);
  }
  const api={parse,seconds};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeckChatReplayImport=api;
})(typeof window==='undefined'?globalThis:window);
