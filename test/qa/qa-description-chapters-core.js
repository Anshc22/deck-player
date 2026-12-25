'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const main=fs.readFileSync('main.js','utf8'),course=require('../fixtures/description-chapters/course.json');
function parser(){const ctx={youtubeDescription:require('../../main-modules/youtube-description')};vm.createContext(ctx);vm.runInContext(main.slice(main.indexOf('function deckParseChapters('),main.indexOf('function deckYoutubeCount(')),ctx);return ctx.deckParseChapters;}
test('all 35 real parenthesized course description chapters survive collection',()=>{const rows=parser()(course.desc);assert.equal(rows.length,35);assert.equal(rows[0].title,'Introduction');assert.equal(rows[0].t,0);assert.equal(rows[1].t,105);});
test('plain and bracketed timestamps, short and long titles retain their complete labels',()=>{const title='A '.repeat(60).trim(),rows=parser()('0:00 Intro\n[01:05] UI\n(1:02:03) '+title);assert.equal(rows.length,3);assert.equal(rows[1].title,'UI');assert.equal(rows[2].t,3723);assert.equal(rows[2].title,title);});
test('description chapter lists have no artificial sixty-entry truncation',()=>{const rows=parser()(Array.from({length:80},(_,i)=>i+':00 Chapter '+i).join('\n'));assert.equal(rows.length,80);});
test('timestamps in URLs, invalid clocks and unlabelled times do not invent chapters',()=>{assert.equal(parser()('https://example.com/1:23 Bad\n0:99 Invalid\n1:77:10 Invalid\n0:30').length,0);});
test('fallback player metadata retains its already gathered chapters and full description',async()=>{
 const chapters=parser()(course.desc),ctx={deckYoutubeCount:value=>value==null?null:Number(value),deckYoutubePlayerInfo:async()=>({ok:true,chapters,desc:course.desc,viewCount:100,live:false})};vm.createContext(ctx);vm.runInContext(main.slice(main.indexOf('async function deckYoutubeDetailsStats('),main.indexOf("ipcMain.handle('yt-video-details'")),ctx);
 const result=await ctx.deckYoutubeDetailsStats('rfscVS0vtbw',{ok:true,chapters:[],desc:null,limited:true});assert.equal(result.chapters.length,35);assert.equal(result.desc,course.desc);
});
function selection({strip=null,cached={},details,native=null}={}){
 const text=fs.readFileSync('renderer/src/js/255-chapter-browser.js','utf8'),ctx={slots:[{url:course.url}],chapterStripFor:()=>strip,pbMedia:()=>native,screens:[],deckVinfoGet:()=>cached};vm.createContext(ctx);vm.runInContext(text.slice(text.indexOf('  function chapterInputFor'),text.indexOf('  function chapterBrowserOpenForSlot')),ctx);return ctx.chapterInputFor(0,details);
}
test('already gathered description chapters open without a mounted player strip',()=>{const chapters=parser()(course.desc),result=selection({cached:{chapters}});assert.equal(result.input,chapters);assert.equal(result.source,'Video chapters');});
test('gathered and newly fetched provider chapters both outrank AI fallback chapters',()=>{const chapters=parser()(course.desc),strip={dataset:{ai:'1'},_chapters:[{t:0,title:'AI intro'}]};assert.equal(selection({strip,cached:{chapters}}).input,chapters);assert.equal(selection({strip,details:{chapters}}).input,chapters);assert.equal(selection({strip}).source,'AI generated');});
test('a limited empty response cannot erase gathered chapters and native chapters stay available',()=>{const chapters=parser()(course.desc);assert.equal(selection({cached:{chapters},details:{chapters:[],limited:true}}).input,chapters);assert.equal(selection({native:{_chapters:chapters}}).input,chapters);assert.equal(selection({native:{_chapters:chapters,_chapterFiles:true}}).input,null);});
test('a complete primary description retains its titles when another metadata read supplies view statistics',async()=>{
 const chapters=parser()(course.desc),ctx={deckYoutubeCount:value=>value==null?null:Number(value),deckYoutubePlayerInfo:async()=>({ok:true,chapters:[{t:0,title:'Older title'}],desc:'Older description',viewCount:100,live:false})};vm.createContext(ctx);vm.runInContext(main.slice(main.indexOf('async function deckYoutubeDetailsStats('),main.indexOf("ipcMain.handle('yt-video-details'")),ctx);const result=await ctx.deckYoutubeDetailsStats('rfscVS0vtbw',{ok:true,chapters,desc:course.desc});assert.equal(result.chapters,chapters);assert.equal(result.desc,course.desc);
});
test('structured YouTube AUTO_CHAPTERS & DESCRIPTION_CHAPTERS extract from InnerTube next and watch HTML',()=>{
 const yd=require('../../main-modules/youtube-description');
 const autoPayload={playerOverlays:{playerOverlayRenderer:{decoratedPlayerBarRenderer:{decoratedPlayerBarRenderer:{playerBar:{multiMarkersPlayerBarRenderer:{markersMap:[{key:'AUTO_CHAPTERS',value:{chapters:[{chapterRenderer:{title:{simpleText:'Understanding token limits'},timeRangeStartMillis:0}},{chapterRenderer:{title:{simpleText:'Sponsor: Blacksmith'},timeRangeStartMillis:153680}},{chapterRenderer:{title:{runs:[{text:'Optimizing '},{text:'T3 Code sidebar'}]},timeRangeStartMillis:331840}}]}}]}}}}}}};
 const autoRows=yd.parseStructuredChapters(autoPayload);
 assert.deepEqual(autoRows,[{t:0,title:'Understanding token limits'},{t:153,title:'Sponsor: Blacksmith'},{t:331,title:'Optimizing T3 Code sidebar'}]);
 const watchHtml='<script>var ytInitialData = '+JSON.stringify(autoPayload)+';</script>';
 assert.deepEqual(yd.chaptersFromWatchHtml(watchHtml),autoRows);
 // DESCRIPTION_CHAPTERS outranks AUTO_CHAPTERS when both exist
 const bothPayload={playerOverlays:{playerOverlayRenderer:{decoratedPlayerBarRenderer:{decoratedPlayerBarRenderer:{playerBar:{multiMarkersPlayerBarRenderer:{markersMap:[{key:'AUTO_CHAPTERS',value:{chapters:[{chapterRenderer:{title:{simpleText:'Auto 1'},timeRangeStartMillis:0}}]}},{key:'DESCRIPTION_CHAPTERS',value:{chapters:[{chapterRenderer:{title:{simpleText:'Creator Intro'},timeRangeStartMillis:0}},{chapterRenderer:{title:{simpleText:'Deep Dive'},timeRangeStartMillis:120000}}]}}]}}}}}}};
 assert.deepEqual(yd.parseStructuredChapters(bothPayload),[{t:0,title:'Creator Intro'},{t:120,title:'Deep Dive'}]);
 // Engagement-panel macroMarkersListItemRenderer fallback works when markersMap is absent
 const macroPayload={engagementPanels:[{engagementPanelSectionListRenderer:{content:{macroMarkersListRenderer:{contents:[{macroMarkersListItemRenderer:{title:{simpleText:'Intro'},timeDescription:{simpleText:'0:00'}}},{macroMarkersListItemRenderer:{title:{simpleText:'Automating task triage'},timeDescription:{simpleText:'10:28'}}}]}}}}]};
 assert.deepEqual(yd.parseStructuredChapters(macroPayload),[{t:0,title:'Intro'},{t:628,title:'Automating task triage'}]);
});
