(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.DeckWorkflowReview=factory();})(typeof window==='object'?window:globalThis,function(){
  'use strict';
  function selectiveRevert(current,changes){
    const patches=[],skipped=[];
    for(const change of changes){
      if(change.secret||change.undone||current[change.id]!==change.to){skipped.push(change.id);continue;}
      patches.push({id:change.id,value:change.from});
    }
    return {patches,skipped};
  }
  function hitKey(hit){return JSON.stringify([hit.kind,hit.url||'',hit.t??-1,hit.sourceId||'',hit.title||'',hit.text||'']);}
  function trailPush(trail,entry){
    const clean={...entry,hits:(entry.hits||[]).slice(0,300)};
    const rows=[...trail.filter(row=>row&&row.id!==clean.id),clean].slice(-12);
    while(JSON.stringify(rows).length>1500000&&rows.length>1)rows.shift();
    return rows;
  }
  function collect(rows,notes,query,scope='all',timeNotes={}){
    const hits=[],seen=new Set(),text=String(query).trim().toLowerCase();
    const add=hit=>{if(!String(hit.title+' '+hit.text).toLowerCase().includes(text))return;const key=hitKey(hit);if(!seen.has(key)){seen.add(key);hits.push(hit);}};
    for(const row of rows){
      if(scope==='all'||scope==='metadata')add({kind:'metadata',url:row.url,title:row.label,text:[row.channel,row.url].filter(Boolean).join(' '),t:-1});
      if(scope==='all'||scope==='notes')for(const [label,note]of Object.entries(row.notes||{}))add({kind:'notes',url:row.url,title:row.label+' · '+label,text:String(note?.text??note),t:-1});
      if(scope==='all'||scope==='transcript')for(const segment of row.segments||[])add({kind:'transcript',url:row.url,title:row.label,text:segment.text,t:segment.t});
    }
    if(scope==='all'||scope==='notes')for(const [key,note]of Object.entries(notes||{}))add({kind:'notes',url:note.url||key,title:note.label||'Saved note',text:[note.note,note.tags].filter(Boolean).join(' '),t:-1});
    if(scope==='all'||scope==='notes')for(const [key,entries]of Object.entries(timeNotes||{})){const row=rows.find(row=>row.url===key||row.key===key);for(const note of Array.isArray(entries)?entries:[])add({kind:'notes',url:note.url||row?.url||key,title:note.label||row?.label||'Timestamp note',text:note.text||'',t:Number.isFinite(note.t)?note.t:-1});}
    return hits;
  }
  function transcriptJobs(jobs,key){
    const score=job=>Math.max(0,(Number(job.to)||0)-(Number(job.from)||0));
    const chosen=[],ranges=new Map();for(const job of jobs.filter(job=>job.state==='complete'&&!job.live).slice().sort((a,b)=>score(b)-score(a)||(Number(b.segments)||0)-(Number(a.segments)||0)||(b.updatedAt||0)-(a.updatedAt||0))){const id=key(job),prior=ranges.get(id)||[],from=Number(job.from)||0,to=Number(job.to)||0;if(prior.some(range=>range[0]<=from&&range[1]>=to))continue;chosen.push(job);ranges.set(id,[...prior,[from,to]]);}return chosen;
  }
  function mergeSegments(...lists){const seen=new Set();return lists.flat().filter(segment=>{const key=JSON.stringify([segment.t,segment.d,segment.text]);if(seen.has(key))return false;seen.add(key);return true;}).sort((a,b)=>a.t-b.t);}
  return {selectiveRevert,hitKey,trailPush,collect,transcriptJobs,mergeSegments};
});
