(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckDiscoveryView=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const sorts=['viewers','viewersUp','az','za','title'];
  const defaults=()=>({sort:'viewers',query:'',min:'',max:'',kind:'all',platform:'all'});
  const count=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
  const text=v=>String(v||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
  function prefs(p={}){return {...defaults(),sort:sorts.includes(p.sort)?p.sort:'viewers',query:String(p.query||'').slice(0,200),min:count(p.min)!=null?String(p.min):'',max:count(p.max)!=null?String(p.max):'',kind:['all','categories','channels'].includes(p.kind)?p.kind:'all',platform:['all','youtube','twitch','kick'].includes(p.platform)?p.platform:'all'};}
  function validate(p){if(p.min!==''&&count(p.min)==null||p.max!==''&&count(p.max)==null)return 'Use a positive viewer count or leave the field empty.';if(p.min!==''&&p.max!==''&&Number(p.min)>Number(p.max))return 'Maximum viewers must be at least the minimum.';return '';}
  function platform(row){if(row.platform)return row.platform;try{const host=new URL(row.url).hostname.replace(/^www\./,'');return host.includes('youtube')||host==='youtu.be'?'youtube':host==='twitch.tv'?'twitch':host==='kick.com'?'kick':'';}catch(_){return '';}}
  function view(rows,p,category=false){
    p=prefs(p);const q=text(p.query),min=count(p.min),max=count(p.max),collator=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'}),name=r=>String(category?r.title||r.name:r.name||r.channel||r.login||r.title||'');
    return (rows||[]).filter(r=>{
      const v=count(r.viewers),kind=r._discoveryKind||'categories';
      if(q&&!text([r.title,r.name,r.channel,r.login,r.game].join(' ')).includes(q))return false;
      if(min!=null&&(v==null||v<min)||max!=null&&(v==null||v>max))return false;
      if(category&&p.kind!=='all'&&kind!==p.kind)return false;
      return category||p.platform==='all'||platform(r)===p.platform;
    }).map((r,i)=>({r,i})).sort((a,b)=>{
      if(p.sort==='az'||p.sort==='za')return (p.sort==='za'?-1:1)*collator.compare(name(a.r),name(b.r))||a.i-b.i;
      if(p.sort==='title')return collator.compare(String(a.r.title||name(a.r)),String(b.r.title||name(b.r)))||a.i-b.i;
      const av=count(a.r.viewers),bv=count(b.r.viewers);if(av==null||bv==null)return av==null&&bv==null?a.i-b.i:av==null?1:-1;
      return (p.sort==='viewersUp'?av-bv:bv-av)||collator.compare(name(a.r),name(b.r))||a.i-b.i;
    }).map(x=>x.r);
  }
  function active(p,category){return Number(!!p.query)+Number(p.min!==''||p.max!=='')+Number(category?p.kind!=='all':p.platform!=='all');}
  return {defaults,prefs,validate,count,view,active};
});
