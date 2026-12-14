(function(root){
  'use strict';
  function review(segments, range={}) {
    const issues=[];let previous=null;
    const add=(index,type,message,t,end)=>issues.push({index,type,message,t:Number.isFinite(t)?Math.max(0,t):0,end:Number.isFinite(end)?end:null});
    const normalized=text=>String(text||'').toLocaleLowerCase().replace(/[\s\p{P}]+/gu,' ').trim();
    for(const [index,cue] of (segments||[]).entries()){
      const {t,d}=cue,text=String(cue.text||'').trim(),end=t+d,valid=Number.isFinite(t)&&Number.isFinite(d)&&t>=0&&d>0;
      if(!valid)add(index,'timing','Invalid start or duration. Check against the recording.',t,end);
      if(!text)add(index,'empty','This subtitle has no text.',t,end);
      if(valid&&Number.isFinite(range.to)&&end>range.to+0.1)add(index,'timing','This subtitle extends beyond the transcribed range.',t,end);
      if(valid&&text.length/d>35&&text.length>45)add(index,'density','Unusually dense text for this duration. Check the timing or wording.',t,end);
      if(valid&&d>20&&text.length<20)add(index,'duration','A short phrase spans a long interval. Check its end time.',t,end);
      if(/\b(.{3,45}?)\s+\1\s+\1\s+\1\b/iu.test(text))add(index,'repetition','A phrase repeats several times. It may be speech or a recognition loop.',t,end);
      if(previous&&valid){
        const gap=t-previous.end;
        if(gap < -0.25)add(index,'overlap','Subtitle overlaps the previous line. Speakers may be talking together.',t,end);
        if(gap>=20)add(index,'gap','No transcript for '+Math.round(gap)+' seconds. This may be silence; replay to check.',previous.end,t);
        if(normalized(text)&&normalized(text)===normalized(previous.text)&&text.length>=8&&gap<3)add(index,'repetition','Same text as the previous line. Check whether it was repeated aloud.',t,end);
      }else if(!previous&&valid&&Number.isFinite(range.from)&&t-range.from>=20)add(index,'gap','No transcript at the start of this range. This may be silence.',range.from,t);
      if(valid)previous={end,text};
    }
    if(previous&&Number.isFinite(range.to)&&range.to-previous.end>=20)add(segments.length-1,'gap','No transcript at the end of this range. This may be silence.',previous.end,range.to);
    return issues;
  }
  const api={review};if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckTranscriptQuality=api;
})(typeof globalThis!=='undefined'?globalThis:this);
