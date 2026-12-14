'use strict';
const {createHash}=require('node:crypto');
const number=v=>v!==null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
function endpoint(p){
  let u;try{u=new URL(p.base);}catch(_){return null;}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return null;
  const path=u.pathname.replace(/\/+$/,'');
  if(p.provider==='opencode-go'&&u.hostname==='opencode.ai'&&/^\/(?:zen|inference)\/go\/v1$/.test(path))return u.origin+path+'/usage';
  if(p.provider==='openrouter'&&u.hostname==='openrouter.ai'&&path==='/api/v1')return u.origin+'/api/v1/key';
  if(p.provider==='deepseek'&&u.hostname==='api.deepseek.com'&&['','/v1'].includes(path))return u.origin+'/user/balance';
  return null;
}
function normalize(provider,j){
  if(provider==='opencode-go'){
    const labels={rolling:'5-hour window',weekly:'Weekly',monthly:'Monthly'};
    const windows=Object.entries(labels).map(([id,label])=>{const v=j?.usage?.[id]||{},used=number(v.percent),reset=Date.parse(v.resetsAt);return {id,label,remaining:used==null?null:Math.max(0,Math.min(100,100-used)),resetsAt:Number.isFinite(reset)?reset:null,status:String(v.status||'').slice(0,40)};});
    return {windows,note:'Provider account allowance. Shared across your OpenCode Go activity.'};
  }
  if(provider==='openrouter'){
    const d=j?.data||{},left=number(d.limit_remaining),limit=number(d.limit),spent=number(d.usage);
    const reset=String(d.limit_reset||'').trim().slice(0,60);
    const parts=[];
    if(spent!=null)parts.push('Spent '+spent.toFixed(2)+' USD');
    if(reset)parts.push('Resets '+reset);
    const unlimited=limit===null&&d.limit===null;
    return {
      balances:[{label:'API key budget remaining',currency:'USD',remaining:left,limit,unlimited,detail:parts.join(' · ')}],
      note:unlimited?'No budget limit on this key — usage bills to your OpenRouter account.':'This key’s budget, not the account wallet.'+(reset?' Reset: '+reset:' Reset: not reported')
    };
  }
  if(provider==='deepseek')return {balances:(Array.isArray(j?.balance_infos)?j.balance_infos:[]).slice(0,5).map(b=>({label:'Available balance',currency:['USD','CNY'].includes(b.currency)?b.currency:'',remaining:number(b.total_balance)})),note:'Provider account credit balance.'};
  return {};
}
function create({fetch:request=globalThis.fetch,now=Date.now}={}){
  const cache=new Map(),pending=new Map();
  async function read(p={}){
    const url=endpoint(p);
    if(!url)return {ok:false,supported:false,note:'This provider or endpoint does not expose an allowance with the configured API key.'};
    const key=typeof p.key==='string'?p.key.trim():'';
    if(!key||key.length>8192||/[\r\n]/.test(key))return {ok:false,supported:true,note:'Connect an API key to read provider usage.'};
    const id=createHash('sha256').update(url+'\0'+key).digest('hex'),old=cache.get(id);
    if(old&&now()-old.at<60000)return old;
    if(pending.has(id))return pending.get(id);
    const job=(async()=>{
      let value;const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),8000);
      try{
        const r=await request(url,{method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:abort.signal,redirect:'error'});
        if(!r.ok)value={ok:false,supported:true,note:r.status===401||r.status===403?'Provider rejected this key. Check the connection.':r.status===429?'Provider usage is rate limited. Retry shortly.':'Provider usage unavailable (HTTP '+r.status+').'};
        else value={ok:true,supported:true,...normalize(p.provider,await r.json())};
      }catch(_){value={ok:false,supported:true,note:'Provider usage unavailable. Retry shortly.'};}finally{clearTimeout(timeout);}
      value.at=now();value.accountId=id;cache.set(id,value);if(cache.size>30)cache.delete(cache.keys().next().value);return value;
    })();
    pending.set(id,job);try{return await job;}finally{pending.delete(id);}
  }
  return {read};
}
module.exports={create,endpoint,normalize};
