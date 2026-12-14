'use strict';
// Model discovery is short. Reasoning/generation can legitimately take much
// longer before a non-streaming response arrives. Every request stays bounded.
function timeout({method='GET',model='',feature='',requested}={}){
 if(method==='GET')return 20000;
 const explicit=Number(requested);
 if(Number.isFinite(explicit)&&explicit>0)return Math.max(60000,Math.min(300000,explicit));
 if(/chapter/i.test(feature))return 300000;
 if(/muse-spark|reasoner|^o[1-9]/i.test(model))return 180000;
 return 60000;
}
module.exports={timeout};
