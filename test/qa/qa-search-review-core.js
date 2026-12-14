'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Review=require('../../renderer/shared/workflow-review'),FW=require('../../renderer/shared/feature-workflows');
test('settings group undo preserves later changes, missing controls and secrets',()=>{
 const result=Review.selectiveRevert({a:'2',b:'later',secret:'',done:'2'},[{id:'a',from:'1',to:'2'},{id:'b',from:'1',to:'2'},{id:'secret',secret:true,from:'',to:''},{id:'gone',from:'1',to:'2'},{id:'done',from:'1',to:'2',undone:1}]);
 assert.deepEqual(result.patches,[{id:'a',value:'1'}]);assert.deepEqual(result.skipped,['b','secret','gone','done']);
});
test('result identity separates indexes, same-time notes and individual chat messages',()=>{
 const base={url:'file:///recording.mkv',t:12,title:'Recording',text:'quoted speech'};
 assert.notEqual(Review.hitKey({...base,kind:'notes'}),Review.hitKey({...base,kind:'transcript'}));
 assert.notEqual(Review.hitKey({...base,kind:'notes'}),Review.hitKey({...base,kind:'notes',text:'other speech'}));
 assert.notEqual(Review.hitKey({...base,kind:'chat',sourceId:'1'}),Review.hitKey({...base,kind:'chat',sourceId:'2'}));
});
test('search keeps history metadata and timed notes alongside transcript evidence',()=>{
 const rows=[{url:'file:///a.mkv',key:'raw:file:///a.mkv',label:'Nocturne',segments:[{t:10,text:'quiet conversation'}],notes:{Summary:'quiet moment'}}];
 const hits=Review.collect(rows,{},'quiet','all',{'raw:file:///a.mkv':[{t:10,text:'quiet conversation'}]});
 assert.deepEqual(hits.map(hit=>hit.kind),['notes','transcript','notes']);assert.equal(hits.at(-1).url,'file:///a.mkv');assert.equal(hits.at(-1).t,10);
 assert.equal(Review.collect(rows,{},'Nocturne','metadata').length,1);assert.equal(Review.collect(rows,{},'quiet','chat').length,0);
});
test('search snapshots update one trail entry and retain query, filter, identity and scroll',()=>{
 let rows=Review.trailPush([],{id:'a',query:'quiet',scope:'notes',row:'key',scroll:112,hits:[]});rows=Review.trailPush(rows,{...rows[0],scroll:200});assert.equal(rows.length,1);assert.equal(rows[0].scroll,200);
 for(let i=0;i<20;i++)rows=Review.trailPush(rows,{id:String(i),hits:[]});assert.equal(rows.length,12);
});
test('trail storage evicts older bulky snapshots within its budget',()=>{
 let rows=[];for(let i=0;i<8;i++)rows=Review.trailPush(rows,{id:String(i),hits:Array.from({length:300},()=>({text:'a'.repeat(1200)}))});assert.ok(JSON.stringify(rows).length<=1500000);assert.equal(rows.at(-1).id,'7');
});
const context={duration:300,position:120,eventOffset:3600,chapters:[{t:10,title:'Opening'},{t:90,title:'Match one'},{t:190,title:'Match two'}]};
test('indexing consistently selects the full recording ahead of a newer excerpt',()=>{const full={id:'full',url:'a',state:'complete',from:0,to:3119,segments:707,updatedAt:1},excerpt={id:'excerpt',url:'a',state:'complete',from:100,to:130,segments:8,updatedAt:2};for(const jobs of [[full,excerpt],[excerpt,full]])assert.deepEqual(Review.transcriptJobs(jobs,job=>job.url),[full]);});
test('separate partial transcription ranges remain searchable without duplicate cues',()=>{const a={url:'a',state:'complete',from:0,to:30},b={url:'a',state:'complete',from:60,to:90};assert.equal(Review.transcriptJobs([a,b],job=>job.url).length,2);const cue={t:10,d:2,text:'speech'};assert.deepEqual(Review.mergeSegments([cue],[cue,{t:70,d:2,text:'later speech'}]),[cue,{t:70,d:2,text:'later speech'}]);});
test('jump resolves media, signed, end, numbered chapter and event times',()=>{for(const [input,target]of [['1:23',83],['+10',130],['-10',110],['end-1:30',210],['chapter 2+5',95],['chapter Opening+10',20],['event 1:02:00',120]])assert.equal(FW.jump(input,context).target,target,input);});
test('jump rejects ambiguous chapters, invalid clocks, dangling signs and out of range positions',()=>{for(const input of ['chapter Match+10','chapter 9','1:99','end-','end+','end 12','end+1','-999','chapter 2-100'])assert.ok(FW.jump(input,context).error,input);});
test('jump rejects unavailable event anchors, infinite duration and malformed chapter timestamps',()=>{assert.ok(FW.jump('event 1:00',{duration:300}).error);assert.ok(FW.jump('end',{duration:Infinity}).error);assert.ok(FW.jump('chapter 1',{chapters:[{title:'Invalid',t:'bad'}]}).error);assert.equal(FW.jump('chapter 1+5',{duration:100,chapters:[{title:'Numeric',t:'10'}]}).target,15);});
