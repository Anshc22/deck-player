'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const fixture=JSON.parse(fs.readFileSync('test/fixtures/live-preview/channels.json','utf8'));
const source=fs.readFileSync('renderer/src/js/36-media-tips-drag-queue.js','utf8');
function setup(reply){
 const info=new Map(),avatars=new Map(),events=[],calls=[];
 const ctx={console,Date,Map,Set,Promise,DECK_CHANNEL_KINDS:{twitch:1,kick:1,'youtube-channel':1},liveStatus:{},ytLiveVideo:{},
  parseUrl:url=>{const u=new URL(url),ref=u.pathname.slice(1);return {kind:u.hostname.includes('twitch')?'twitch':u.hostname.includes('kick')?'kick':ref.startsWith('@')?'youtube-channel':'youtube',channel:ref,id:u.searchParams.get('v')};},
  deckChannelOf:url=>({platform:url.includes('twitch')?'twitch':url.includes('kick')?'kick':'youtube',channel:new URL(url).pathname.slice(1)}),
  deckVinfoGet:url=>info.get(url)||{},deckVinfoSet:(url,patch)=>info.set(url,{...info.get(url),...patch}),
  avatarCacheSet:(url,img)=>avatars.set(url,img),avatarCacheGet:url=>avatars.get(url),deckCanonUrl:url=>url,
  deckLVSet:(url,patch)=>{const p={...patch};if(p.live)ctx.liveStatus[url]='on';ctx.deckVinfoSet(url,p);},
  deckVideoFactsFetch:url=>calls.push(['facts',url]),deckVinfoFetch:(url,opts)=>{calls.push(['video',url,opts]);return Promise.resolve();},
  deckLiveThumb:()=>'',CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
  window:{deck:{chanPreview:async key=>{calls.push(['channel',key]);return typeof reply==='function'?reply(key):reply;}},dispatchEvent:event=>events.push(event)}
 };
 vm.createContext(ctx);
 const run=(start,end)=>vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end)),ctx);
 run('  const deckVinfoInflight','  const deckVinfoTried');
 run('  const deckChanPrevCache','  function deckDateLine');
 run('  function deckMediaTipFetch','  function deckMediaTipAvatarLoad');
 const thumb=fs.readFileSync('renderer/src/js/07-slot-extras-paste-suggest.js','utf8');
 vm.runInContext(thumb.slice(thumb.indexOf('  function deckTipThumb'),thumb.indexOf('  function deckContentTag')),ctx);
 return {ctx,info,avatars,events,calls};
}
test('group metadata request reaches the channel provider and publishes live artwork and facts',async()=>{
 const {ctx,calls,info,events}=setup(fixture.twitch),url=fixture.twitch.url;
 await ctx.deckMediaTipFetch(url,{facts:true});
 assert.equal(calls.length,1);assert.equal(calls[0][0],'channel');assert.equal(info.get(url).title,fixture.twitch.live.title);
 assert.equal(info.get(url).viewers,fixture.twitch.live.viewers);assert.equal(ctx.deckTipThumb(url),fixture.twitch.live.thumb);
 assert.ok(events.some(event=>event.type==='deck-media-info'&&event.detail.urls.includes(url)));
});
test('offline channels show their actual avatar instead of a stale broadcast image',async()=>{
 const {ctx,info}=setup({...fixture.twitch,live:null}),url=fixture.twitch.url;
 await ctx.deckMediaTipFetch(url);assert.equal(info.get(url).live,false);assert.equal(ctx.deckTipThumb(url),fixture.twitch.avatar);
});
test('missing YouTube live results do not incorrectly mark the channel offline',async()=>{
 const {ctx,info}=setup({...fixture.twitch,platform:'youtube',live:null}),url='https://www.youtube.com/@LofiGirl';
 await ctx.deckMediaTipFetch(url);assert.equal(info.get(url).live,undefined);
});
test('YouTube channel live result keeps the playable video identity and thumbnail',async()=>{
 const url='https://www.youtube.com/@LofiGirl',video='https://www.youtube.com/watch?v=jfKfPfyJRdk',result={...fixture.twitch,live:{...fixture.twitch.live,url:video}};
 const {ctx}=setup(result);await ctx.deckMediaTipFetch(url);assert.equal(ctx.ytLiveVideo[url],'jfKfPfyJRdk');assert.equal(ctx.deckTipThumb(url),result.live.thumb);
});
test('channel lookups are shared across preview consumers and bounded to three active reads',async()=>{
 const pending=[];let active=0,peak=0;
 const {ctx,calls}=setup(()=>new Promise(resolve=>{active++;peak=Math.max(peak,active);pending.push(()=>{active--;resolve(fixture.twitch);});}));
 const jobs=Array.from({length:8},(_,i)=>ctx.deckMediaTipFetch('https://www.twitch.tv/stream'+i));
 const duplicate=ctx.deckMediaTipFetch('https://www.twitch.tv/stream0');assert.equal(calls.length,3);
 while(pending.length){pending.shift()();await new Promise(resolve=>setImmediate(resolve));}
 await Promise.all([...jobs,duplicate]);assert.equal(calls.length,8);assert.equal(peak,3);
 await ctx.deckMediaTipFetch('https://www.twitch.tv/stream0');assert.equal(calls.length,8);
});
test('failed provider reads can retry and never publish fabricated channel data',async()=>{
 let tries=0;const {ctx,info}=setup(()=>{if(++tries===1)throw Error('Provider unavailable');return fixture.twitch;}),url=fixture.twitch.url;
 assert.equal(await ctx.deckMediaTipFetch(url),null);assert.equal(info.size,0);await ctx.deckMediaTipFetch(url);assert.equal(info.get(url).title,fixture.twitch.live.title);
});
test('ordinary video metadata continues down its existing facts path',async()=>{
 const {ctx,calls}=setup(fixture.twitch),url='https://www.youtube.com/watch?v=efU6PNsXG6E';await ctx.deckMediaTipFetch(url,{facts:true});assert.deepEqual(calls.map(call=>call[0]),['facts','video']);assert.equal(ctx.deckTipThumb(url),'https://i.ytimg.com/vi/efU6PNsXG6E/mqdefault.jpg');
});
test('Kick uses channel metadata and normalized artwork through the same preview path',async()=>{
 assert.ok(fixture.kick.ok,'A real Kick channel fixture is required');
 const {ctx,info}=setup(fixture.kick),url='https://kick.com/xqc';await ctx.deckMediaTipFetch(url);assert.equal(info.get(url).channel,fixture.kick.name);assert.equal(ctx.deckTipThumb(url),fixture.kick.live?.thumb||fixture.kick.avatar);
});
