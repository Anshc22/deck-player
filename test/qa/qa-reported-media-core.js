'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const engine=require('../../main-modules/transcription-engine');
test('Whisper sections with no speech produce no cues instead of invalid timestamp failures',()=>{
  assert.deepEqual(engine.parseSegments({transcription:[]},300),[]);
  assert.deepEqual(engine.parseSegments({transcription:[{timestamps:{from:'00:00:00,000',to:'00:00:02,000'},text:'[BLANK_AUDIO]'}]},300),[]);
});
test('Whisper timestamp strings and millisecond offsets remain valid',()=>{
  const cues=engine.parseSegments({transcription:[{offsets:{from:1000,to:2500},text:'A real sentence.'}]},30);
  assert.equal(cues[0].t,1);assert.equal(cues[0].d,1.5);
});
test('malformed spoken cues remain errors instead of fabricated timings',()=>{
  assert.throws(()=>engine.parseSegments({segments:[{start:'bad',end:'bad',text:'Speech'}]},30),/timestamp/);
});
function queueContext(items,index,playing){
  const source=fs.readFileSync('renderer/src/js/74-pack4.js','utf8');
  const ctx={ytQueue:items,ytQueueIndex:index,slots:playing.map(url=>({url})),p4Get:()=> '1',deckCanonUrl:url=>String(url||'').toLowerCase(),deckWatchSnapshot:()=>({}),deckWatchInfo:()=>({done:true}),deckIsWatched:()=>true,saveQueue(){},renderQueue(){},errorLine:{},setTimeout(){},clearTimeout(){}};
  vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  function qAutoRmOn()'),source.indexOf('  function qAutoSweepSoon(')),ctx);return ctx;
}
test('auto-removal protects videos playing in every slot and retains exact queue identity',()=>{
  const current={url:'one'},other={url:'two'},done={url:'three'},ctx=queueContext([current,other,done],0,['one','two']);
  assert.equal(ctx.qAutoSweep(),1);assert.equal(ctx.ytQueue.length,2);assert.equal(ctx.ytQueue[ctx.ytQueueIndex],current);
});
test('empty watched queue has no selected index',()=>{const ctx=queueContext([{url:'old'}],0,[]);ctx.qAutoSweep();assert.equal(ctx.ytQueueIndex,-1);});
test('auto-removal preserves deliberately re-added watched items until watched again',()=>{
  const t0=1000,added={url:'rewatch',keepWatchedAt:t0+500};
  let watchedAt=t0;
  const ctx=queueContext([added],0,[]);
  ctx.deckWatchInfo=()=>({done:true,last:watchedAt});
  assert.equal(ctx.qAutoSweep(),0,'re-added watched item must not be swept immediately');
  assert.equal(ctx.ytQueue.length,1);
  watchedAt=t0+1000;
  assert.equal(ctx.qAutoSweep(),1,'item watched again after re-add must be swept');
  assert.equal(ctx.ytQueue.length,0);
});
test('switching from unsupported AI to ready Offline recomputes Transcribe availability',async()=>{
  const source=fs.readFileSync('renderer/src/js/212-local-transcription.js','utf8'),nodes=new Map();
  const ui={isConnected:true,querySelector(id){if(!nodes.has(id))nodes.set(id,{value:id==='#ltEngine'?'offline':'',hidden:false,textContent:''});return nodes.get(id);}};
  let updates=0;const ctx={LT:{ui},localStorage:{getItem:()=>null},ltPaintModelChoice(){},ltCall:async()=>({tools:{ready:true,ffmpeg:true,ffprobe:true}}),ltUpdateStatus(){updates++;},ltMessage(){}};
  vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  async function ltEngineDetail()'),source.indexOf('  function ltPaintCapability(')),ctx);
  await ctx.ltEngineDetail();assert.ok(updates>0,'Offline readiness must release stale AI disable state');
});
test('OpenSubtitles retries a transient file-transfer failure without requesting another download quota',async()=>{
  const original=global.fetch;let posts=0,gets=0;
  global.fetch=async(url,options)=>{if(options?.method==='POST'){posts++;return new Response(JSON.stringify({link:'https://dl.opensubtitles.com/qa.srt',file_name:'qa.srt',remaining:4}),{status:200});}gets++;if(gets===1)throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ECONNRESET'}});return new Response('1\n00:00:01,000 --> 00:00:03,000\nA subtitle line.\n');};
  try{const result=await require('../../main-modules/local-media').osDownload({key:'fixture-key',fileId:1});assert.equal(result.ok,true,JSON.stringify(result));assert.equal(posts,1);assert.equal(gets,2);}finally{global.fetch=original;}
});
test('job refresh recovers a missed completion event and releases the Transcribe button',async()=>{
  const source=fs.readFileSync('renderer/src/js/212-local-transcription.js','utf8');
  const ctx={LT:{request:1,job:{id:'saved-job',state:'transcribing',updatedAt:1}},ltCall:async()=>({jobs:[{id:'saved-job',state:'complete',updatedAt:2}]}),ltPaintJobs(){},ltUpdateStatus(){},ltMessage(){},ltReadResult:async()=>{}};
  vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('  async function ltRefreshJobs()'),source.indexOf('  // Waiting and preparation')),ctx);
  await ctx.ltRefreshJobs();assert.equal(ctx.LT.job.state,'complete');
});
test('DGG bigscreen aggregates valid watchers across idle/unsupported users and refreshes cleanly',async()=>{
  const OriginalWebSocket=global.WebSocket;
  const sockets=[];
  class FakeWebSocket{
    constructor(){
      this.closed=false;
      sockets.push(this);
      setTimeout(()=>{
        if(this.closed)return;
        this.onopen&&this.onopen();
        const users=sockets.length===1
          ?[
            {nick:'idleUser'},
            {nick:'badPlat',watching:{platform:'rumble',id:'abc'}},
            {nick:'alice',watching:{platform:'twitch',id:'destiny'}},
            {nick:'bob',watching:{platform:'TWITCH',id:'Destiny'}},
            {nick:'carol',attributes:{watching:{platform:'youtube',id:'dQw4w9WgXcQ'}}}
          ]
          :[
            {nick:'idle2'},
            {nick:'dave',watching:{platform:'kick',id:'destiny'}}
          ];
        this.onmessage&&this.onmessage({data:'NAMES '+JSON.stringify({users})});
      },5);
    }
    close(){this.closed=true;}
    send(){}
  }
  global.WebSocket=FakeWebSocket;
  try{
    const handlers=new Map();
    require('../../main-modules/dgg-live').create().register({handle:(ch,fn)=>handlers.set(ch,fn)});
    const dggStreams=handlers.get('dgg-streams');
    const first=await dggStreams(null,null);
    assert.equal(first.ok,true,JSON.stringify(first));
    assert.equal(first.streams.length,2);
    assert.deepEqual(first.streams[0],{platform:'twitch',id:'destiny',watchers:2});
    assert.deepEqual(first.streams[1],{platform:'youtube',id:'dQw4w9WgXcQ',watchers:1});
    // Live roster updates: QUIT removes bob, UPDATEUSER switches carol, JOIN adds eve, MSG updates watching.
    const ws=sockets[0];
    ws.onmessage({data:'QUIT '+JSON.stringify({nick:'bob'})+'\nUPDATEUSER '+JSON.stringify({nick:'carol',attributes:{watching:null}})+'\nJOIN '+JSON.stringify({nick:'eve',watching:{platform:'twitch',id:'destiny'}})+'\nMSG '+JSON.stringify({id:'m1',nick:'alice',watching:{platform:'linkers',id:'dividenzl'},data:'hi'})});
    const updated=await dggStreams(null,null);
    assert.equal(updated.ok,true);
    assert.equal(updated.streams.length,2);
    assert.equal(updated.streams.find(s=>s.platform==='twitch'&&s.id==='destiny')?.watchers,1);
    assert.equal(updated.streams.find(s=>s.platform==='linkers'&&s.id==='dividenzl')?.watchers,1);
    // Refresh reconnects and waits for the fresh NAMES frame.
    const refreshed=await dggStreams(null,{refresh:true});
    assert.equal(refreshed.ok,true);
    assert.equal(sockets.length,2);
    assert.deepEqual(refreshed.streams,[{platform:'kick',id:'destiny',watchers:1}]);
  }finally{
    global.WebSocket=OriginalWebSocket;
  }
});
test('ai-images blocks IPv4-mapped IPv6 loopback URLs normalized to hex',async()=>{
  const aiImages=require('../../main-modules/ai-images');
  const res=await aiImages.fetchImage('http://[::ffff:127.0.0.1]/secret.png');
  assert.equal(res.ok,false);
  assert.match(String(res.error||''),/public/i);
});
test('deckWebsiteIs never misclassifies native Kick/Twitch/YouTube URLs as websites even with stale kind',()=>{
  const src=fs.readFileSync('renderer/src/js/187-website-slot.js','utf8');
  const start=src.indexOf('  function deckWebsiteIs(');
  const end=src.indexOf('  function deckWebsitePaint(',start);
  const ctx={
    parseUrl:(u)=>{
      if(/^https:\/\/kick\.com\/destiny$/i.test(u))return {kind:'kick',channel:'destiny'};
      if(/^https:\/\/example\.com/i.test(u))return {kind:'website',page:u};
      return null;
    }
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(start,end),ctx);
  assert.equal(ctx.deckWebsiteIs('https://kick.com/destiny','website'),false);
  assert.equal(ctx.deckWebsiteIs('https://example.com/page','website'),true);
  assert.equal(ctx.deckWebsiteIs('','website'),true);
});
test('deckTuneVodBuffer scales HLS VOD forward buffer by active slot count and skips live/hover streams',()=>{
  const src=fs.readFileSync('renderer/src/js/23-kick-vod-copy-native-player.js','utf8');
  const start=src.indexOf('  function deckVodActiveMediaSlots(');
  const end=src.indexOf('  async function deckAttachHlsVideo(',start);
  const ctx={layoutCount:4,slots:[{url:'https://kick.com/destiny/videos/1',parsed:{kind:'kick-vod'}}],screens:[]};
  vm.createContext(ctx);
  vm.runInContext(src.slice(start,end),ctx);
  const vodHls={config:{maxBufferLength:20,maxMaxBufferLength:60,maxBufferSize:30e6,backBufferLength:30},levels:[{details:{live:false}}]};
  assert.equal(ctx.deckTuneVodBuffer(vodHls),true);
  assert.equal(vodHls.config.maxBufferLength,240);
  assert.equal(vodHls.config.maxMaxBufferLength,600);
  assert.equal(vodHls.config.maxBufferSize,140*1000*1000);
  assert.equal(vodHls.config.backBufferLength,60);
  // 3+ active media slots step down to the multi-grid 90s / 64MB cap
  ctx.slots=[
    {url:'https://kick.com/a/videos/1',parsed:{kind:'kick-vod'}},
    {url:'https://kick.com/b/videos/2',parsed:{kind:'kick-vod'}},
    {url:'https://kick.com/c/videos/3',parsed:{kind:'kick-vod'}}
  ];
  assert.equal(ctx.deckTuneVodBuffer(vodHls),true);
  assert.equal(vodHls.config.maxBufferLength,90);
  assert.equal(vodHls.config.maxMaxBufferLength,300);
  assert.equal(vodHls.config.maxBufferSize,64*1000*1000);
  assert.equal(vodHls.config.backBufferLength,30);
  // Live streams and hover previews are untouched
  const liveHls={config:{maxBufferLength:20},levels:[{details:{live:true}}]};
  assert.equal(ctx.deckTuneVodBuffer(liveHls),false);
  assert.equal(liveHls.config.maxBufferLength,20);
  const hoverHls={_deckHover:true,config:{maxBufferLength:12},levels:[{details:{live:false}}]};
  assert.equal(ctx.deckTuneVodBuffer(hoverHls),false);
  assert.equal(hoverHls.config.maxBufferLength,12);
});
test('deckOpenLocalPaths prompts Add to queue or Replace when the target stream slot is occupied',async()=>{
  const src=fs.readFileSync('renderer/src/js/106-local-media.js','utf8');
  const start=src.indexOf('  function deckOpenLocalPaths(');
  const end=src.indexOf('  function deckLocalNiceName(',start);
  let loaded=[],queued=[],choice='queue',prompts=0;
  const ctx={
    activeSlot:0,
    layoutCount:1,
    MAX_SLOTS:4,
    slots:[null,null,null,null],
    applyLayout(){ctx.appliedLayouts=(ctx.appliedLayouts||0)+1;},
    input:{value:''},
    errorLine:{textContent:''},
    ytQueueIndex:-1,
    baseName:(p)=>String(p||'').split(/[/\\]/).pop(),
    pathToFileUrl:(p)=>'file:///'+String(p||'').replace(/\\/g,'/'),
    fileUrlToPath:(u)=>String(u||'').replace(/^file:\/\/\//,''),
    setActiveSlot:(i)=>{ctx.activeSlot=i;},
    deckQueueAddItem:(u,lbl)=>{if(queued.some(x=>x.url===u))return 'exists';queued.push({url:u,label:lbl});return 'added';},
    deckInQueue:(u)=>queued.findIndex(x=>x.url===u),
    saveQueue(){},
    renderQueue(){},
    loadUrl:(u,i)=>{loaded.push({url:u,slot:i});ctx.slots[i]={url:u};},
    deckConfirmLocalSlotAction:async(si,urls,labels)=>{prompts++;ctx.lastPrompt={si,urls,labels};return choice;}
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(start,end),ctx);
  // 1. Empty slot: plays immediately without prompting
  ctx.deckOpenLocalPaths(['C:/media/Ep1.mkv'],0);
  assert.equal(prompts,0);
  assert.equal(loaded.length,1);
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep1.mkv');
  // 2. Occupied slot + "Add to queue" (single file): queues without replacing slot 0
  choice='queue';
  const resQ1=await ctx.deckOpenLocalPaths(['C:/media/Ep2.mkv'],0);
  assert.equal(resQ1,'queue');
  assert.equal(prompts,1);
  assert.equal(loaded.length,1,'must not replace occupied slot when Add to queue is chosen');
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep1.mkv');
  assert.deepEqual(queued.map(x=>x.label),['Ep2.mkv']);
  // 3. Occupied slot + "Add to queue" (multiple files): natural-sorts and queues all without replacing slot 0
  const resQM=await ctx.deckOpenLocalPaths(['C:/media/Ep10.mkv','C:/media/Ep3.mkv'],0);
  assert.equal(resQM,'queue');
  assert.equal(prompts,2);
  assert.equal(loaded.length,1);
  assert.deepEqual(queued.map(x=>x.label),['Ep2.mkv','Ep3.mkv','Ep10.mkv']);
  // 3b. Occupied slot + "Add to library": adds to Media library (deckQueueAddItem) without replacing slot 0
  choice='library';
  const resLib=await ctx.deckOpenLocalPaths(['C:/media/EpLib.mkv'],0);
  assert.equal(resLib,'library');
  assert.equal(prompts,3);
  assert.equal(loaded.length,1,'must not replace occupied slot when Add to library is chosen');
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep1.mkv');
  assert.deepEqual(queued.map(x=>x.label),['Ep2.mkv','Ep3.mkv','Ep10.mkv','EpLib.mkv']);
  // 4. Occupied slot + "Cancel": neither queues nor replaces
  choice='cancel';
  const resCancel=await ctx.deckOpenLocalPaths(['C:/media/Ep4.mkv'],0);
  assert.equal(resCancel,'cancel');
  assert.equal(prompts,4);
  assert.equal(loaded.length,1);
  assert.equal(queued.length,4);
  // 5. Occupied slot + "Replace": replaces slot 0 with first file and queues batch
  choice='replace';
  const resRep=await ctx.deckOpenLocalPaths(['C:/media/Ep5.mkv','C:/media/Ep6.mkv'],0);
  assert.equal(resRep,'replace');
  assert.equal(prompts,5);
  assert.equal(loaded.length,2);
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep5.mkv');
  assert.deepEqual(queued.map(x=>x.label),['Ep2.mkv','Ep3.mkv','Ep10.mkv','EpLib.mkv','Ep5.mkv','Ep6.mkv']);
  // 6. Automatic folder step ({ replace: true }): replaces directly without prompting
  ctx.deckOpenLocalPaths(['C:/media/Ep7.mkv'],0,{replace:true});
  assert.equal(prompts,5,'opts.replace must bypass confirmation prompt');
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep7.mkv');
  // 7. Occupied slot + specific slot choice ('slot:1'): opens in slot 1 while keeping slot 0 playing
  choice='slot:1';
  const resSlot=await ctx.deckOpenLocalPaths(['C:/media/Ep8.mkv'],0);
  assert.equal(resSlot,'slot:1');
  assert.equal(ctx.slots[0].url,'file:///C:/media/Ep7.mkv','slot 0 must stay untouched');
  assert.equal(ctx.slots[1].url,'file:///C:/media/Ep8.mkv','slot 1 must receive incoming file');
  assert.equal(ctx.activeSlot,1);
  // 8. All visible slots occupied + 'new-slot': expands layoutCount and opens in first free slot (slot 2)
  ctx.layoutCount=2;
  choice='new-slot';
  const resNew=await ctx.deckOpenLocalPaths(['C:/media/Ep9.mkv'],0);
  assert.equal(resNew,'new-slot');
  assert.equal(ctx.layoutCount,3,'layoutCount must expand for the new slot');
  assert.equal(ctx.appliedLayouts,1,'applyLayout must run when expanding layout');
  assert.equal(ctx.slots[2].url,'file:///C:/media/Ep9.mkv','new slot 2 must receive incoming file');
  assert.equal(ctx.activeSlot,2);
});
test('skipMarkersDetect uses AI web search (with query refinement) when subtitles lack markers and retains info for future uses',async()=>{
  const src=fs.readFileSync('renderer/src/js/277-skip-markers.js','utf8');
  const end=src.indexOf('  // Auto AI chapters for local files');
  const store={};
  let videoEl={_plFile:'C:/shows/Severance.S01E01.1080p.mkv',_deckInfo:{duration:2700},duration:2700,currentTime:10,isConnected:true,addEventListener(){},closest:()=>({querySelector:()=>null,appendChild(){}})};
  const ctx={
    activeSlot:0,
    slots:[{url:'file:///C:/shows/Severance.S01E01.1080p.mkv'}],
    localStorage:{getItem:(k)=>store[k]||null,setItem:(k,v)=>{store[k]=String(v);},removeItem:(k)=>{delete store[k];}},
    plVideo:()=>videoEl,
    plSlotOf:()=>0,
    plOsd(){},
    fmtTime:(s)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'),
    subQueryFrom:(name)=>({q:'Severance',season:1,episode:1}),
    subAITranscript:async()=>null,
    aiKey:()=>'test-key',
    aiModelConfigured:()=>true,
    deckAiJson:(raw)=>JSON.parse(raw),
    window:{deck:{}}
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(0,end),ctx);
  const webQueries=[],chatCalls=[];
  const webSearch=async(p)=>{
    webQueries.push(p.query||p.show);
    if(p.query==='Severance S01E01 opening credits recap timestamps'){
      return {ok:true,query:p.query,results:[{title:'Severance S01E01 Timestamps',snippet:'Recap 0:00-0:35, Opening title sequence 0:38-1:50, End credits start at 43:30.'}]};
    }
    return {ok:true,query:p.query||'initial',results:[]};
  };
  const chat=async(messages)=>{
    chatCalls.push(messages);
    if(chatCalls.length===1)return JSON.stringify({searchQuery:'Severance S01E01 opening credits recap timestamps'});
    return JSON.stringify({recap:{start:0,end:35},intro:{start:38,end:110},credits:{start:2610,end:2700}});
  };
  const plain=(v)=>JSON.parse(JSON.stringify(v));
  const markers=plain(await ctx.skipMarkersDetect(0,{chat,webSearch,force:true,acoustic:false}));
  assert.ok(markers,'AI web search must resolve skip markers');
  assert.equal(webQueries.length,2,'AI query refinement must issue a second web search');
  assert.deepEqual(markers.recap,{a:0,b:35});
  assert.deepEqual(markers.intro,{a:38,b:110});
  assert.deepEqual(markers.credits,{a:2610,b:2700});
  // Retained for future uses:
  // A) Same episode moved to a different drive/folder matches by ep: key with zero new AI/web calls
  videoEl._plFile='D:/archive/Severance.S01E01.1080p.mkv';
  ctx.slots[0]={url:'file:///D:/archive/Severance.S01E01.1080p.mkv'};
  const byEp=plain(await ctx.skipMarkersDetect(0,{chat:()=>{throw new Error('must use retained episode markers');},webSearch:()=>{throw new Error('must not search again');}}));
  assert.deepEqual(byEp.intro,{a:38,b:110});
  assert.deepEqual(byEp.recap,{a:0,b:35});
  // B) Next episode of the show with slightly longer duration (2760s vs 2700s) inherits show markers & shifts credits tail to the new end
  videoEl._plFile='D:/archive/Severance.S01E02.1080p.mkv';
  videoEl._deckInfo={duration:2760};
  videoEl.duration=2760;
  ctx.slots[0]={url:'file:///D:/archive/Severance.S01E02.1080p.mkv'};
  const byShow=plain(ctx.skipMarkersFor(0));
  assert.equal(byShow.inherited,true);
  assert.deepEqual(byShow.intro,{a:38,b:110});
  assert.deepEqual(byShow.credits,{a:2670,b:2760},'inherited credits must align to the end of the 2760s episode');
});
test('aiTopicChapters covers the full video length across all windows even with MM:SS:00, missing hours, or non-error empty windows',async()=>{
  const src=fs.readFileSync('renderer/src/js/95-ai-studio.js','utf8');
  const end=src.indexOf('  const AI_CHAPTER_PENDING_KEY');
  const fmtTime=(sec)=>{sec=Math.max(0,Math.floor(sec));const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60),s=sec%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(s).padStart(2,'0');};
  const ctx={
    slots:[],
    fmtTime,
    aiModel:()=>'test-model',
    aiChat:async()=>'',
    deckChapterEnforceMin:(list,dur)=>list.filter(c=>c&&Number.isFinite(c.t)&&c.t>=0&&c.t<dur).sort((a,b)=>a.t-b.t).filter((c,i,a)=>!i||c.t>a[i-1].t),
    deckChapterMergeToTarget:(list)=>list,
    deckChapterMinHint:()=>''
  };
  vm.createContext(ctx);
  vm.runInContext(src.slice(0,end),ctx);
  // 4 windows over a 7200s (2h) recording:0..1800, 1800..3600, 3600..5400, 5400..7200
  const segments=[];
  for(let t=0;t<7200;t+=30)segments.push({t,d:20,text:'Line at '+fmtTime(t)});
  const out=await ctx.aiTopicChapters(segments,7200,{
    partial:true,
    chat:async(messages)=>{
      const w=JSON.parse(messages.find(m=>m.role==='user').content).window;
      if(w.from===0){
        // First cue slightly after 0:00 + MM:SS:00 format ("20:15:00" for 20m15s)
        return '**0:04** - [Cold Open]\n20:15:00 - Deep Dive';
      }
      if(w.from===1800){
        // Model returns prose without valid timestamps (no provider error!) -> must NOT stop at 1800s!
        return 'The previous deep dive topic continues throughout this section without a shift.';
      }
      if(w.from===3600){
        // Hour prefix omitted in hour 1+ ("10:00" meaning 1:10:00 = 4200s)
        return '10:00 - Hour Two Debate';
      }
      // Final window (5400..7200): normal H:MM:SS up to near end
      return '1:35:00 - Final Q&A\n1:58:00 - Closing Remarks';
    }
  });
  assert.equal(!out.partial,true,'must complete all windows instead of stopping early at window 2');
  assert.equal(out.coverageEnd,7200);
  assert.deepEqual( Array.from(out.list,c=>c.t),[0,1215,4200,5700,7080]);
  assert.deepEqual( Array.from(out.list,c=>c.title),['Cold Open','Deep Dive','Hour Two Debate','Final Q&A','Closing Remarks']);
});
