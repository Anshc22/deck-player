(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckQuotaAlerts=api;})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  const finite=v=>typeof v==='number'&&Number.isFinite(v);
  function options(p={}){return {enabled:p.enabled!==false,percent:finite(p.percent)?Math.max(0,Math.min(100,p.percent)):20,balance:finite(p.balance)?Math.max(0,p.balance):1};}
  function signals(result,p={},now=Date.now()){
    const o=options(p);if(!o.enabled||!result?.ok||!finite(result.at)||now-result.at>600000)return [];
    const all=[];
    function add(id,label,value,threshold,unit,reset){
      if(!finite(value)||value>threshold||finite(reset)&&reset<=now)return;
      const level=value<=0?3:value<=threshold/4?2:1;
      all.push({id,label,remaining:value,unit,level,resetsAt:finite(reset)?reset:null});
    }
    for(const w of result.windows||[])add('window:'+w.id,w.label,w.remaining,o.percent,'%',w.resetsAt);
    for(const b of result.balances||[]){if(b.unlimited)continue;const percent=finite(b.limit)&&b.limit>0&&finite(b.remaining)?Math.max(0,b.remaining/b.limit*100):null;if(percent!==null)add('balance:'+b.currency,b.label,percent,o.percent,'%',null);else if(b.currency)add('balance:'+b.currency,b.label,b.remaining,o.balance,b.currency,null);}
    return all;
  }
  function advance(previous,result,p={},now=Date.now()){
    const state=previous&&typeof previous==='object'&&!Array.isArray(previous)?{...previous}:{},events=[];
    if(!result?.ok||!result.accountId||!options(p).enabled||!finite(result.at)||now-result.at>600000)return {state,events};
    const current=signals(result,p,now),active=new Set(current.map(s=>s.id)),prefix=result.accountId+':';
    const reported=new Set([...(result.windows||[]).filter(w=>finite(w.remaining)).map(w=>'window:'+w.id),...(result.balances||[]).filter(b=>finite(b.remaining)||b.unlimited).map(b=>'balance:'+b.currency)]);
    for(const key of Object.keys(state))if(key.startsWith(prefix)&&reported.has(key.slice(prefix.length))&&!active.has(key.slice(prefix.length)))delete state[key];
    for(const signal of current){const key=prefix+signal.id,old=state[key],reset=old?.resetsAt&&old.resetsAt<=now&&signal.resetsAt!==old.resetsAt;
      if(!old||reset||signal.level>old.level){events.push(signal);state[key]={level:signal.level,resetsAt:signal.resetsAt,at:now};}
    }
    const kept=Object.entries(state).filter(([,v])=>v&&finite(v.at)&&now-v.at<400*86400000).sort((a,b)=>b[1].at-a[1].at).slice(0,100);
    return {state:Object.fromEntries(kept),events};
  }
  return {options,signals,advance};
});
