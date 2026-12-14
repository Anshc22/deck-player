'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parse,register}=require('../../main-modules/youtube-storyboards');
test('storyboard parser decodes signed URLs and tolerates JSON whitespace',()=>{
  const spec='https://i.ytimg.com/sb/efU6PNsXG6E/storyboard3_L$L/$N.jpg?sqp=one&two=2|160#90#100#5#5#5000#M$M#sig';
  assert.equal(parse('"playerStoryboardSpecRenderer" : { "spec" : '+JSON.stringify(spec).replace('&','\\u0026')+'}'),spec);
  assert.equal(parse('"playerLiveStoryboardSpecRenderer":{"spec":"live"}'),null);
});
test('storyboards load independently of the API-key details endpoint',async()=>{
  let handler;const urls=[];register({ipcMain:{handle:(name,fn)=>{assert.equal(name,'yt-storyboards');handler=fn;}},net:{fetch:async url=>{urls.push(url);return {ok:true,text:async()=>JSON.stringify({playerStoryboardSpecRenderer:{spec:'https://i.ytimg.com/sb/a|160#90'}})};}}});
  assert.equal((await handler({},'efU6PNsXG6E')).ok,true);assert.equal(urls.length,1);assert.ok(!urls[0].includes('key='));assert.equal((await handler({},'invalid')).ok,false);
});
test('sprite URL preserves provider level indexes and frame names',()=>{
  const source=fs.readFileSync('renderer/src/js/83-replay-story.js','utf8');const ctx={};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function sbParse'),source.indexOf('  function sbYtId')),ctx);
  const sb=ctx.sbParse('https://i.ytimg.com/sb/a/L$L/$N.jpg?q=x|0#0#0#0#0#0#bad#|160#90#100#5#5#5000#M$M#sig');
  assert.equal(ctx.sbTile(sb,0,130).url,'https://i.ytimg.com/sb/a/L1/M1.jpg?q=x&sigh=sig');
});
test('Twitch and Kick history read cached video artwork before channel avatars',()=>{
  const source=fs.readFileSync('renderer/src/js/33-history-hooks-viewers.js','utf8'),ctx={parseUrl:()=>({kind:'twitch-vod'}),deckVinfoGet:()=>({thumb:'https://static-cdn.jtvnw.net/video.jpg'}),deckAvatarTag:()=>'<avatar>'};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function deckHistThumb'),source.indexOf('  function deckHistBarRows')),ctx);assert.equal(ctx.deckHistThumb('https://www.twitch.tv/videos/2913962001').thumb,'https://static-cdn.jtvnw.net/video.jpg');
});

test('chapter browser rejects a strip belonging to the previous video',()=>{
  const source=fs.readFileSync('renderer/src/js/255-chapter-browser.js','utf8'),strip={dataset:{vid:'old-video'}},ctx={document:{querySelector:()=>strip},slots:[{url:'https://youtube.com/watch?v=new-video',parsed:{id:'new-video'}}],chapterVideoId:owner=>owner?.parsed?.id};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function chapterStripFor'),source.indexOf('  function chapterBrowserOpenForSlot')),ctx);assert.equal(ctx.chapterStripFor(0),null);strip.dataset.vid='new-video';assert.equal(ctx.chapterStripFor(0),strip);
});
