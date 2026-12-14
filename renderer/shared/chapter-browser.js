(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckChapterBrowserModel=factory();})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const text=(value,limit=500)=>typeof value==='string'?value.trim().slice(0,limit):'';
  function seconds(value){if(typeof value!=='number'&&!(typeof value==='string'&&value.trim()))return null;const n=Number(value);return Number.isFinite(n)&&n>=0?n:null;}
  function stamp(t){const n=Math.floor(t),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=String(n%60).padStart(2,'0');return h?h+':'+String(m).padStart(2,'0')+':'+s:m+':'+s;}
  function normalize(input,duration){
    const length=seconds(duration),rows=[];
    for(const item of Array.isArray(input)?input:[]){if(!item||typeof item!=='object')continue;const t=seconds(item.t??item.start);if(t===null||length>0&&t>=length)continue;
      rows.push({t,title:text(item.title||item.name),description:text(item.description||item.summary,1200),tags:(Array.isArray(item.tags)?item.tags:[]).map(tag=>text(tag,80)).filter(Boolean).slice(0,8),providedEnd:seconds(item.end??item.endTime)});
    }
    rows.sort((a,b)=>a.t-b.t);
    const unique=[];for(const row of rows){const previous=unique.at(-1);if(previous?.t===row.t){if(!previous.title&&row.title)previous.title=row.title;if(!previous.description&&row.description)previous.description=row.description;continue;}unique.push(row);}
    return unique.map((row,index)=>{const candidates=[unique[index+1]?.t,length>0?length:null,row.providedEnd].filter(n=>Number.isFinite(n)&&n>row.t),end=candidates.length?Math.min(...candidates):null,title=row.title||'Chapter '+(index+1);return {...row,index,title,end,duration:end===null?null:end-row.t,search:[title,row.description,...row.tags,stamp(row.t),end===null?'':stamp(end)].join(' ').toLocaleLowerCase()};});
  }
  function active(rows,position){if(!Number.isFinite(position)||position<0)return -1;let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid].t<=position)lo=mid+1;else hi=mid;}const index=lo-1;return index>=0&&(rows[index].end===null||position<rows[index].end)?index:-1;}
  function matches(row,query){return row.search.includes(String(query||'').trim().toLocaleLowerCase());}
  function storyboardURL(value){try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&(url.hostname==='ytimg.com'||url.hostname.endsWith('.ytimg.com'))?url.href:null;}catch(_){return null;}}
  return {normalize,active,matches,stamp,storyboardURL};
});
