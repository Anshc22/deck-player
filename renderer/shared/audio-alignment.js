(function(root){
  'use strict';
  function prefixes(values){const sum=new Float64Array(values.length+1),sq=new Float64Array(values.length+1);for(let i=0;i<values.length;i++){sum[i+1]=sum[i]+values[i];sq[i+1]=sq[i]+values[i]*values[i];}return {sum,sq};}
  function correlation(a,b,lag,pa,pb,limit=Infinity){const start=Math.max(0,-lag),end=Math.min(a.length,b.length-lag,start+limit),n=end-start;if(n<2)return 0;let dot=0;for(let i=start;i<end;i++)dot+=a[i]*b[i+lag];const sa=pa.sum[end]-pa.sum[start],sb=pb.sum[end+lag]-pb.sum[start+lag],va=pa.sq[end]-pa.sq[start]-sa*sa/n,vb=pb.sq[end+lag]-pb.sq[start+lag]-sb*sb/n;return va>1e-12&&vb>1e-12?(dot-sa*sb/n)/Math.sqrt(va*vb):0;}
  function envelope(samples,hop){const result=new Float32Array(Math.floor(samples.length/hop));for(let i=0;i<result.length;i++){let power=0;for(let j=0;j<hop;j++)power+=samples[i*hop+j]**2;result[i]=Math.log1p(Math.sqrt(power/hop)*1000);}return result;}
  function align(a,b,{rate=2000,maxLag=30,minSeconds=3}={}){
    if(a.length<rate*minSeconds||b.length<rate*minSeconds)return {ok:false,reason:'Not enough overlapping audio. Choose at least three seconds of shared sound.'};
    const hop=Math.max(1,Math.round(rate*.02)),ea=envelope(a,hop),eb=envelope(b,hop),pa=prefixes(ea),pb=prefixes(eb),minimum=Math.ceil(minSeconds*rate/hop),range=Math.min(Math.floor(maxLag*rate/hop),Math.max(ea.length,eb.length)-minimum),peaks=[];
    for(let lag=-range;lag<=range;lag++){if(Math.min(ea.length,eb.length-lag)-Math.max(0,-lag)<minimum)continue;peaks.push({lag,score:correlation(ea,eb,lag,pa,pb)});}peaks.sort((x,y)=>y.score-x.score);const best=peaks[0];if(!best||best.score<.65)return {ok:false,reason:'No reliable shared-audio match. Different commentary, silence or edits can prevent alignment.',score:best?.score||0};
    const runner=peaks.find(p=>Math.abs(p.lag-best.lag)>25),margin=best.score-(runner?.score||0);if(margin<.025)return {ok:false,reason:'Several offsets match similarly. Use a distinctive speech or event section.',score:best.score};
    const p1=prefixes(a),p2=prefixes(b);let fine={lag:best.lag*hop,score:0};for(let lag=best.lag*hop-hop;lag<=best.lag*hop+hop;lag++){if(Math.min(a.length,b.length-lag)-Math.max(0,-lag)<rate*minSeconds)continue;const score=Math.abs(correlation(a,b,lag,p1,p2,rate*16));if(score>fine.score)fine={lag,score};}
    const high=fine.score>=.7,medium=best.score>=.85&&margin>=.08&&fine.score>=.25;if(!high&&!medium)return {ok:false,reason:'The loudness pattern matches, but the sound itself is too different to approve an offset.',score:fine.score};
    return {ok:true,offset:(high?fine.lag:best.lag*hop)/rate,score:fine.score,envelope:best.score,margin,confidence:high?'high':'medium',resolution:high?1/rate:hop/rate,overlap:Math.max(0,Math.min(a.length,b.length-fine.lag)-Math.max(0,-fine.lag))/rate};
  }
  const api={align,envelope,correlation,prefixes};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckAudioAlignment=api;
})(typeof globalThis!=='undefined'?globalThis:this);
