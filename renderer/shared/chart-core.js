/* Shared numeric geometry. Retain extrema when reducing dense time series. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckCharts=api;})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  function niceMax(value,steps=4){const n=Number(value);if(!Number.isFinite(n)||n<=0)return 1;const rough=n/steps,pow=10**Math.floor(Math.log10(rough));const step=[1,2,2.5,5,10].find(x=>x*pow>=rough)*pow;return Math.ceil(n/step)*step;}
  function segments(rows,x,y,gap=Infinity){const out=[];let prior;for(const row of rows||[]){const t=Number(x(row)),v=Number(y(row));if(!Number.isFinite(t)||!Number.isFinite(v)){prior=undefined;continue;}if(prior===undefined||t<prior||t-prior>gap)out.push([]);out.at(-1).push(row);prior=t;}return out;}
  function reduce(rows,x,pixels){if(rows.length<=Math.max(8,pixels*4))return rows;const out=[];let bucket=[],last;const flush=()=>{if(!bucket.length)return;let min=0,max=0;bucket.forEach((r,i)=>{if(r.v<bucket[min].v)min=i;if(r.v>bucket[max].v)max=i;});[...new Set([0,min,max,bucket.length-1])].sort((a,b)=>a-b).forEach(i=>out.push(bucket[i].r));bucket=[];};for(const r of rows){const b=Math.floor(x(r));if(b!==last){flush();last=b;}bucket.push({r,v:Number(r.bps??r.privateMB??r.v)});}flush();return out;}
  function spark(rows,{w=100,h=24,x=r=>r.t,y=r=>r.v,zero=false,gap=Infinity,className=''}={}){w=Math.max(8,Number(w)||100);h=Math.max(8,Number(h)||24);const seg=segments(rows,x,y,gap),all=seg.flat(),vals=all.map(y);if(!all.length)return '';let lo=zero?0:Math.min(...vals),hi=Math.max(zero?1:lo,...vals);if(hi===lo){lo-=Math.max(1,Math.abs(lo)*.05);hi+=Math.max(1,Math.abs(hi)*.05);}const t0=x(all[0]),span=x(all.at(-1))-t0,px=r=>span?2+(x(r)-t0)/span*(w-4):w/2,py=r=>2+(hi-y(r))/(hi-lo)*(h-4),point=r=>px(r).toFixed(2)+','+py(r).toFixed(2);const paths=seg.map(a=>a.length===1?'<circle cx="'+px(a[0]).toFixed(2)+'" cy="'+py(a[0]).toFixed(2)+'" r="1.5" fill="currentColor"/>':'<polyline points="'+a.map(point).join(' ')+'" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/>').join('');return '<svg class="deck-spark '+className.replace(/[^\w -]/g,'')+'" viewBox="0 0 '+w+' '+h+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none" aria-hidden="true">'+paths+'</svg>';}
  function draw(canvas,rows,options={}){
    const {x=r=>r.t,y=r=>r.v,format=v=>String(v),ticks=[],refs=[],gap=Infinity,hover=null,empty='No samples yet',label='Time series'}=options;
    const W=Math.max(100,options.width||canvas.clientWidth||400),H=options.height||210,dpr=Math.min(4,options.pixelRatio||globalThis.devicePixelRatio||1),ctx=canvas.getContext('2d');
    canvas._deckChartSnapshot={rows,options:{...options}};
    canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);canvas.style.height=H+'px';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
    const css=getComputedStyle(canvas),token=(name,fallback)=>css.getPropertyValue(name).trim()||fallback,dim=token('--text-dim','#a4a9b5'),grid=token('--line','#323541'),accent=token('--focus','#ed7396');
    const fontSize=11*Math.max(.8,Math.min(1.8,parseFloat(css.getPropertyValue('--font-scale'))||1));ctx.font=fontSize+'px '+(css.fontFamily||'sans-serif');ctx.lineJoin='round';ctx.lineCap='round';
    const segs=segments(rows,x,y,gap),valid=segs.flat(),max=niceMax(Math.max(1,...valid.map(y),...refs.map(r=>r.value))),yTicks=Array.from({length:5},(_,i)=>max*i/4);
    const L=Math.max(40,...yTicks.map(v=>ctx.measureText(format(v)).width+14)),R=14,T=18,B=Math.max(30,fontSize*2.2),plotW=Math.max(10,W-L-R),plotH=H-T-B;
    const start=options.start??x(valid[0]||{t:0}),end=options.end??x(valid.at(-1)||{t:1}),span=Math.max(1,end-start),px=r=>L+(x(r)-start)/span*plotW,py=v=>T+(1-v/max)*plotH;
    canvas._deckChartLayout={left:L,right:W-R,top:T,bottom:H-B,yMax:max,rows:valid,x:valid.map(px)};
    if(canvas.getAttribute('role')!=='img')canvas.setAttribute('role','img');const description=label+'. '+valid.length+' samples'+(valid.length?', latest '+format(y(valid.at(-1))):'. '+empty);if(canvas.getAttribute('aria-label')!==description)canvas.setAttribute('aria-label',description);
    ctx.strokeStyle=grid;ctx.lineWidth=1;ctx.fillStyle=dim;ctx.textAlign='right';
    yTicks.forEach(v=>{const yp=Math.round(py(v))+.5;ctx.beginPath();ctx.moveTo(L,yp);ctx.lineTo(W-R,yp);ctx.stroke();ctx.fillText(format(v),L-10,yp+4);});
    ctx.textAlign='left';const labels=[];
    ticks.filter(k=>k.t>=start&&k.t<=end).forEach(k=>{const xp=L+(k.t-start)/span*plotW;ctx.globalAlpha=.5;ctx.beginPath();ctx.moveTo(Math.round(xp)+.5,T);ctx.lineTo(Math.round(xp)+.5,H-B);ctx.stroke();ctx.globalAlpha=1;const width=ctx.measureText(k.label).width,l=Math.max(L,Math.min(W-R-width,xp-width/2));if(!labels.some(a=>l<a[1]+12&&l+width>a[0]-12)){ctx.fillStyle=dim;ctx.fillText(k.label,l,H-8);labels.push([l,l+width]);}});
    if(!valid.length){ctx.textAlign='center';ctx.fillStyle=dim;const lines=[];let text='';for(const word of empty.split(/\s+/)){const next=text?text+' '+word:word;if(text&&ctx.measureText(next).width>plotW-20){lines.push(text);text=word;}else text=next;}if(text)lines.push(text);lines.forEach((line,i)=>ctx.fillText(line,L+plotW/2,T+plotH/2+(i-(lines.length-1)/2)*fontSize*1.5));ctx.textAlign='left';return null;}
    ctx.save();ctx.beginPath();ctx.rect(L-3,T-3,plotW+6,plotH+6);ctx.clip();
    ctx.setLineDash([4,5]);refs.forEach(r=>{ctx.strokeStyle=r.color;ctx.globalAlpha=.7;ctx.beginPath();ctx.moveTo(L,py(r.value));ctx.lineTo(W-R,py(r.value));ctx.stroke();});ctx.setLineDash([]);ctx.globalAlpha=1;
    segs.forEach(seg=>{
      const reduced=reduce(seg.map(r=>({source:r,t:x(r),v:y(r)})),r=>L+(r.t-start)/span*plotW,plotW),points=reduced.map(r=>r.source);
      if(options.style==='bars'){ctx.fillStyle=accent;let spacing=plotW;for(let i=1;i<points.length;i++){const distance=px(points[i])-px(points[i-1]);if(distance>0)spacing=Math.min(spacing,distance);}const bw=Math.max(1,Math.min(24,spacing*.7));for(const p of points)ctx.fillRect(px(p)-bw/2,py(y(p)),bw,py(0)-py(y(p)));return;}
      if(options.style==='scatter'||points.length===1){ctx.fillStyle=accent;for(const p of points){ctx.beginPath();ctx.arc(px(p),py(y(p)),2.5,0,Math.PI*2);ctx.fill();}return;}
      ctx.beginPath();points.forEach((r,i)=>i?ctx.lineTo(px(r),py(y(r))):ctx.moveTo(px(r),py(y(r))));ctx.lineTo(px(points.at(-1)),py(0));ctx.lineTo(px(points[0]),py(0));ctx.closePath();
      if(options.style!=='line'&&options.style!=='step'){ctx.save();ctx.globalAlpha=.13;ctx.fillStyle=accent;ctx.fill();ctx.restore();}
      ctx.beginPath();points.forEach((r,i)=>{if(!i)ctx.moveTo(px(r),py(y(r)));else{if(options.style==='step')ctx.lineTo(px(r),py(y(points[i-1])));ctx.lineTo(px(r),py(y(r)));}});ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.stroke();
    });
    let hit=null;if(Number.isFinite(hover)&&valid.length){hit=valid.reduce((best,r)=>!best||Math.abs(px(r)-hover)<Math.abs(px(best)-hover)?r:best,null);const xp=px(hit),yp=py(y(hit));ctx.strokeStyle=dim;ctx.lineWidth=1;ctx.setLineDash([2,4]);ctx.beginPath();ctx.moveTo(xp,T);ctx.lineTo(xp,H-B);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=accent;ctx.beginPath();ctx.arc(xp,yp,4,0,Math.PI*2);ctx.fill();ctx.strokeStyle=token('--bg','#15151c');ctx.lineWidth=2;ctx.stroke();}
    ctx.restore();return hit;
  }
  function surface(canvas){
    const w=Math.max(8,canvas.clientWidth||Number(canvas.dataset.chartW)||canvas.width),h=Math.max(8,canvas.clientHeight||Number(canvas.dataset.chartH)||canvas.height),dpr=Math.min(4,globalThis.devicePixelRatio||1),ctx=canvas.getContext('2d');if(Number(canvas.dataset.chartW)!==w)canvas.dataset.chartW=w;if(Number(canvas.dataset.chartH)!==h)canvas.dataset.chartH=h;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}ctx.setTransform(dpr,0,0,dpr,0,0);
    const css=getComputedStyle(canvas),get=(key,fallback)=>css.getPropertyValue(key).trim()||fallback;
    return {ctx,w,h,bg:get('--bg-inset','#15151c'),grid:get('--line','#323541'),text:get('--text-dim','#a4a9b5'),accent:get('--focus','#ed7396'),signal:get('--chart-positive','#48a87e'),hot:get('--chart-negative','#d86773')};
  }
  return {niceMax,segments,reduce,spark,draw,surface};
});
