(function(root){
  'use strict';
  function png(source,{title='Deck chart',subtitle='',legend=[]}={}){
    const snapshot=source?._deckChartSnapshot;if(!snapshot)throw Error('Wait for the chart to finish drawing.');
    const css=getComputedStyle(source),width=Math.max(960,Math.min(1600,source.clientWidth||960)),scale=2,plot=document.createElement('canvas');
    plot.style.cssText='position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';plot.style.width=width+'px';plot.style.fontFamily=css.fontFamily;
    for(const token of ['--text-dim','--line','--focus','--font-scale','--bg','--bg-inset'])plot.style.setProperty(token,css.getPropertyValue(token));
    document.body.append(plot);
    try{
      root.DeckCharts.draw(plot,snapshot.rows,{...snapshot.options,width,height:300,pixelRatio:scale,hover:null});
      const out=document.createElement('canvas'),height=450,ctx=out.getContext('2d');out.width=width*scale;out.height=height*scale;ctx.scale(scale,scale);
      const color=(name,fallback)=>css.getPropertyValue(name).trim()||fallback;
      ctx.fillStyle=color('--bg-inset','#15151c');ctx.fillRect(0,0,width,height);ctx.fillStyle=color('--text','#e5e7eb');ctx.font='600 21px '+(css.fontFamily||'sans-serif');ctx.fillText(String(title).slice(0,120),24,35,width-48);
      ctx.fillStyle=color('--text-dim','#a4a9b5');ctx.font='13px '+(css.fontFamily||'sans-serif');
      const line=(text,y)=>ctx.fillText(String(text),24,y,width-48);
      line(subtitle,61);ctx.drawImage(plot,0,80,width,300);
      let x=24,y=411;for(const entry of legend){const label=typeof entry==='string'?entry:entry.label,ink=typeof entry==='string'?color('--focus','#ed7396'):entry.color||color('--focus','#ed7396'),size=ctx.measureText(label).width+38;if(x+size>width-24){x=24;y+=21;}ctx.fillStyle=ink;ctx.fillRect(x,y-9,14,3);ctx.fillStyle=color('--text-dim','#a4a9b5');ctx.fillText(label,x+21,y-4);x+=size;}
      line('Deck · '+(snapshot.options.style||'area')+' · '+snapshot.rows.length+' samples · gaps indicate missing samples',height-12);
      return {dataURL:out.toDataURL('image/png'),width:out.width,height:out.height};
    }finally{plot.remove();}
  }
  root.DeckChartExport={png};
})(window);
