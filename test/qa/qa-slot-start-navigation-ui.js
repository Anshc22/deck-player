'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url'),{launch}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/slot-start-navigation'),profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile'),baseline=process.argv.includes('--before');
const episode=pathToFileURL(resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'))).href;
const speech=pathToFileURL(path.resolve('test/fixtures/translation/spanish.wav')).href;
const course='https://www.youtube.com/watch?v=rfscVS0vtbw';
const artifacts=()=>['dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe','dist/standard-arm64/win-arm64-unpacked/resources/app.asar','dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe','dist/arm64/win-arm64-unpacked/resources/app.asar'].map(file=>({file,size:fs.statSync(file).size,mtime:fs.statSync(file).mtimeMs,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const placesFile=path.join(profile,'deck-window-places.json');
  if(fs.existsSync(placesFile)){const places=JSON.parse(fs.readFileSync(placesFile,'utf8'));for(const win of Object.values(places.wins||{}))if(win.kind!=='main')win.open=false;fs.writeFileSync(placesFile,JSON.stringify(places));}
  const original=artifacts(),{app,page,errors}=await launch({profile}),checks=[],failures=[],states={};
  const shot=async name=>{await page.mouse.move(1,1);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:path.join(OUT,(baseline?'before-':'')+name+'.png'),animations:'disabled'});};
  const check=async(name,run)=>{try{await run();checks.push(name);console.log('PASS '+name);}catch(error){failures.push({name,error:error.stack,state:await page.evaluate(()=>({slots:window.__deck25.slots(),media:[...document.querySelectorAll('.screen-frame')].map(frame=>({slot:frame.dataset.slot,iframe:frame.querySelector('iframe')?.src,webview:frame.querySelector('webview')?.src,native:!!frame.querySelector('.nv-main')}))})).catch(()=>null)});await shot('failure-'+failures.length);console.log('FAIL '+name+': '+error.message);}};
  const load=async(url,i=0)=>{await page.evaluate(({url,i})=>{window.__qaPreviousMedia=document.querySelector('.screen-frame[data-slot="'+i+'"] .nv-main');return window.__deck25.loadUrlSlot(url,i);},{url,i});await page.waitForFunction(({url,i})=>{const m=document.querySelector('.screen-frame[data-slot="'+i+'"] .nv-main');return window.__deck25.slotInfo(i)?.url===url&&m!==window.__qaPreviousMedia&&m?.readyState>=2;},{url,i},{timeout:15000});};
  const playback=()=>page.evaluate(()=>{const m=document.querySelector('.screen-frame[data-slot="0"] .nv-main');return {slot:window.__deck25.state().slots[0],paused:window.__deck25.dkSlotPaused(0),muted:window.__deck25.effectiveMuted(0),media:m&&{paused:m.paused,ended:m.ended,muted:m.muted,volume:m.volume,time:m.currentTime},defaults:window.__deck25.playbackDefaults(0)};});
  try{
    await page.setViewportSize({width:1500,height:950});
    await page.evaluate(()=>{window.DeckStartup.all();for(let i=0;i<16;i++)window.__deck25.closeSlot(i);window.__deck25.qaLayout(1);localStorage.removeItem('deck_item_prefs_v1');localStorage.removeItem('deck_volmem_v1');localStorage.removeItem('deck_resume_v1');});
    await check('a different item added to a paused and muted slot starts without inheriting that state',async()=>{
      await load(episode);await page.evaluate(()=>window.__deck25.dkSlotPlay(0,false));
      if(!await page.evaluate(()=>window.__deck25.slots()[0].muted))await page.locator('.mute-slot[data-slot="0"]').evaluate(button=>button.click());
      await page.evaluate(()=>window.__deck25.qaSlotUserSet(0,{muted:true}));
      states.outgoing=await playback();await load(speech);await page.waitForTimeout(200);states.newItem=await playback();await shot('new-item');
      assert.deepEqual({paused:states.newItem.paused,muted:states.newItem.muted},{paused:false,muted:false},'New item inherited pause/mute from the outgoing video');
    });
    if(!baseline)await check('saved mute is honored and a later manual unmute is not reversed',async()=>{
      await load(episode);assert.equal((await playback()).muted,true,'The episode has its own explicitly saved mute');
      await page.locator('.mute-slot[data-slot="0"]').evaluate(button=>button.click());assert.equal((await playback()).muted,false);
      await page.waitForTimeout(3100);assert.equal((await playback()).muted,false,'A delayed settings retry reversed the manual unmute');
    });
    if(!baseline){
      await check('reloading the same video retains deliberate pause and mute',async()=>{
        await page.evaluate(()=>{window.__deck25.dkSlotPlay(0,false);window.__deck25.qaSlotUserSet(0,{muted:true});window.__deck25.playbackApply(0);});await load(episode);const p=await playback();assert.equal(p.paused,true);assert.equal(p.muted,true);assert.equal(p.media.paused,true);states.sameVideo=p;
      });
      await check('new media starts normally when remembering per-item settings is disabled',async()=>{
        await page.evaluate(()=>localStorage.setItem('deck_item_mem','0'));
        try{await load(speech);const p=await playback();assert.equal(p.paused,false);assert.equal(p.muted,false);}finally{await page.evaluate(()=>localStorage.removeItem('deck_item_mem'));}
      });
      await check('explicit workspace restore still honors its paused and muted state',async()=>{
        await load(episode);const snapshot=await page.evaluate(()=>{window.__deck25.dkSlotPlay(0,false);window.__deck25.qaSlotUserSet(0,{muted:true});window.__deck25.playbackApply(0);return window.__deck25.workspaceSnapshot('QA playback state');});
        await load(speech);await page.evaluate(snapshot=>window.__deck25.workspaceSwitch(snapshot),snapshot);await page.waitForFunction(url=>window.__deck25.slotInfo(0)?.url===url&&document.querySelector('.screen-frame[data-slot="0"] .nv-main')?.readyState>=2,episode);const p=await playback();assert.equal(p.paused,true);assert.equal(p.muted,true);states.restored=p;
      });
      await check('adding media to another slot leaves existing playback audible and advancing',async()=>{
        await page.evaluate(()=>{window.__deck25.qaLayout(2);window.__deck25.closeSlot(1);});await load(episode);await page.evaluate(()=>{window.__deck25.qaSlotUserSet(0,{muted:false});window.__deck25.playbackApply(0);window.__deck25.dkSlotPlay(0,true);});const before=await playback();await load(speech,1);await page.waitForTimeout(450);const after=await playback();assert.equal(after.paused,false);assert.equal(after.muted,false);assert.ok(after.media.time>before.media.time+.2);assert.equal(await page.evaluate(()=>window.__deck25.dkSlotPaused(1)),false);assert.equal(await page.evaluate(()=>window.__deck25.effectiveMuted(1)),false);states.otherSlot={before,after};
      });
      await check('automatic queue handoff starts the next video after the current item ends',async()=>{
        await page.evaluate(({speech,episode})=>{window.__deck25.closeSlot(1);window.__deck25.qaLayout(1);window.__deck25.setActive(0);window.__deck25.queueClear();window.__deck25.queueAdd(speech,'Spanish speech');window.__deck25.queueAdd(episode,'Nocturne S01E02');const box=document.getElementById('queueAutoplay');if(!box.checked)box.click();window.__deck25.queuePlay(0);},{speech,episode});
        await page.waitForFunction(url=>window.__deck25.slotInfo(0)?.url===url&&document.querySelector('.screen-frame[data-slot="0"] .nv-main')?.readyState>=2,speech);
        await page.evaluate(()=>{const m=document.querySelector('.screen-frame[data-slot="0"] .nv-main');m.currentTime=m.duration-.2;return m.play();});
        await page.waitForFunction(url=>window.__deck25.slotInfo(0)?.url===url&&document.querySelector('.screen-frame[data-slot="0"] .nv-main')?.readyState>=2,episode,{timeout:15000});const p=await playback();assert.equal(p.paused,false);assert.equal(p.muted,false);assert.equal(p.media.paused,false);states.queueHandoff=p;
      });
      await check('a real YouTube video autoplays unmuted after replacing paused muted media',async()=>{
        await load(episode,1);await page.evaluate(()=>{window.__deck25.dkSlotPlay(1,false);window.__deck25.qaSlotUserSet(1,{muted:true});window.__deck25.playbackApply(1);});
        const navigated=page.waitForEvent('framenavigated',{predicate:frame=>frame.url().includes('youtube.com/embed/rfscVS0vtbw'),timeout:25000});await page.evaluate(url=>window.__deck25.loadUrlSlot(url,1),course);const frame=await navigated;
        await frame.waitForFunction(()=>{const p=document.getElementById('movie_player'),v=p?.querySelector('video');return v&&v.readyState>=2&&!v.paused&&v.currentTime>.25&&p.getPlayerState?.()===1;},null,{timeout:25000});
        states.youtube=await frame.evaluate(()=>{const v=document.querySelector('#movie_player video'),p=document.getElementById('movie_player');return {paused:v.paused,muted:v.muted,volume:v.volume,time:v.currentTime,playerState:p.getPlayerState?.(),id:p.getVideoData?.().video_id};});
        assert.equal(states.youtube.paused,false);assert.equal(states.youtube.muted,false);assert.equal(states.youtube.id,'rfscVS0vtbw');assert.equal(await page.evaluate(()=>window.__deck25.effectiveMuted(1)),false);await frame.waitForFunction(time=>document.querySelector('#movie_player video')?.currentTime>time+.25,states.youtube.time,{timeout:10000});await shot('youtube-autoplay');
      });
      for(const [platform,url,host]of [['Twitch','https://www.twitch.tv/zackrawrr','player.twitch.tv'],['Kick','https://kick.com/xqc','player.kick.com']])await check(platform+' receives autoplay and unmuted intent for a new stream',async()=>{
        await load(episode,1);await page.evaluate(()=>{window.__deck25.dkSlotPlay(1,false);window.__deck25.qaSlotUserSet(1,{muted:true});window.__deck25.playbackApply(1);});await page.evaluate(url=>window.__deck25.loadUrlSlot(url,1),url);
        await page.waitForFunction(({platform,host})=>{const frame=document.querySelector('.screen-frame[data-slot="1"]'),kind=window.__deck25.slots()[1]?.kind;return kind?.startsWith(platform.toLowerCase())&&(frame?.querySelector('iframe')?.src.includes(host)||!!frame?.querySelector('.nv-main'));},{platform,host});
        const intent=await page.locator('.screen-frame[data-slot="1"]').evaluate(frame=>{const embed=frame.querySelector('iframe'),media=frame.querySelector('.nv-main');return embed?{type:'embed',src:embed.src}:{type:'native',autoplay:media.autoplay,muted:media.muted,paused:media.paused};});
        if(intent.type==='embed'){const params=new URL(intent.src).searchParams;assert.equal(params.get('autoplay'),'true');assert.equal(params.get('muted'),'false');}else{await page.waitForFunction(()=>{const media=document.querySelector('.screen-frame[data-slot="1"] .nv-main');return media?.readyState>=2&&!media.paused;},null,{timeout:30000});assert.equal(intent.muted,false);intent.started=true;}
        assert.equal(await page.evaluate(()=>window.__deck25.effectiveMuted(1)),false);assert.equal(await page.evaluate(()=>window.__deck25.dkSlotPaused(1)),false);states[platform]={...intent,requested:url,resolved:await page.evaluate(()=>window.__deck25.slotInfo(1)?.url)};
      });
      await page.evaluate(()=>{window.__deck25.closeSlot(1);window.__deck25.qaLayout(1);});await load(episode);await page.evaluate(()=>{window.__deck25.qaSlotUserSet(0,{muted:false});window.__deck25.playbackApply(0);window.__deck25.dkSlotPlay(0,true);window.__deck25.userSeek(0,100,{history:false});});
    }
    await check('History and narrow layouts never create global return controls',async()=>{
      for(const width of [1500,520]){await page.setViewportSize({width,height:950});await page.evaluate(()=>window.__deck25.historyStatsOpen());await page.locator('#fxModal.history-stats-dialog.open').waitFor();assert.equal(await page.locator('#deckNavTrail,#searchResultReturn,.deck-navigation-dock').count(),0);await page.evaluate(()=>window.__deck25.uaClose('fxModal'));}await shot('navigation-removed');
    });
    await check('hard reload keeps new-media autoplay without global return controls',async()=>{
      await page.setViewportSize({width:1500,height:950});await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);await page.evaluate(()=>window.DeckStartup.all());await load(episode);await page.evaluate(()=>{window.__deck25.dkSlotPlay(0,false);window.__deck25.qaSlotUserSet(0,{muted:true});window.__deck25.playbackApply(0);});await load(speech);const p=await playback();assert.equal(p.paused,false);assert.equal(p.muted,false);assert.equal(await page.locator('#deckNavTrail,#searchResultReturn').count(),0);await shot('after-reload');
    });
    assert.deepEqual(artifacts(),original);
    const providerErrors=errors.filter(error=>error==='getLayoutMap() must be called from a top-level browsing context or allowed by the permission policy.');
    const appErrors=errors.filter(error=>!providerErrors.includes(error));
    fs.writeFileSync(path.join(OUT,baseline?'before.json':'verification.json'),JSON.stringify({passed:checks.length,checks,failures,states,errors:appErrors,providerErrors,artifactsUnchanged:true,artifacts:original},null,2));
    assert.deepEqual(appErrors,[]);assert.deepEqual(failures,[]);
  }finally{await app.evaluate(({app})=>app.isQuitting=true).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
