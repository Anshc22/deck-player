(function(root) {
  'use strict';
  const stop=new Set('a an and are as at be by for from had has have how i in is it of on or that the this to was were what when where which who with you video watched about'.split(' '));
  function tokens(s){return [...new Set(String(s||'').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]{2,}/gu)||[])].filter(w=>!stop.has(w));}
  function chunks(doc) {
    const out=[];let lines=[],size=0,start=-1;
    const flush=()=>{if(lines.length)out.push({url:doc.url,label:doc.label,t:start,text:lines.join(' ')});lines=[];size=0;start=-1;};
    for(const s of doc.segments||[]){const text=String(s.text||'').trim();if(!text)continue;if(lines.length&&(size+text.length>900||(s.t>=0&&start>=0&&s.t-start>90)))flush();if(!lines.length)start=Number.isFinite(s.t)?s.t:-1;lines.push(text);size+=text.length;}
    flush();return out;
  }
  function search(docs,query,extra=[]){
    const original=tokens(query),expanded=tokens(extra.join(' ')).filter(t=>!original.includes(t)),rows=docs.flatMap(chunks),terms=[...original,...expanded];
    if(!terms.length)return [];
    const sets=rows.map(r=>new Set(tokens(r.text+' '+r.label))),df=new Map(terms.map(t=>[t,sets.reduce((n,set)=>n+Number(set.has(t)),0)]));
    const ranked=rows.map((row,i)=>{const ts=sets[i];let score=0;for(const t of terms)if(ts.has(t))score+=(original.includes(t)?2:1)*Math.log(1+(rows.length+1)/((df.get(t)||0)+1));if(String(row.text).toLowerCase().includes(String(query).toLowerCase()))score+=6;return {...row,id:'c'+i,score};}).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.t-b.t);
    const counts=new Map();return ranked.filter(x=>{const n=counts.get(x.url)||0;counts.set(x.url,n+1);return n<5;});
  }
  function validMoments(raw,segments){const max=Math.max(0,...segments.map(s=>Number(s.t)||0));return (Array.isArray(raw)?raw:[]).filter(x=>Number.isFinite(x.t)&&x.t>=0&&x.t<=max+1&&typeof x.text==='string').map(x=>({t:x.t,text:x.text.slice(0,600)})).sort((a,b)=>a.t-b.t).slice(0,12);}
  const api={tokens,chunks,search,validMoments};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.DeckTranscriptSearch=api;
})(typeof window==='undefined'?globalThis:window);
