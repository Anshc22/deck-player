'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {launch}=require('./lib/audit-app');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/live-preview'),profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile');
(async()=>{
 const artifacts=()=>['dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe','dist/standard-arm64/win-arm64-unpacked/resources/app.asar','dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe','dist/arm64/win-arm64-unpacked/resources/app.asar'].map(file=>({file,size:fs.statSync(file).size,mtime:fs.statSync(file).mtimeMs,sha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}));
 fs.mkdirSync(OUT,{recursive:true});const before=artifacts(),checks=[],{app,page,errors}=await launch({profile});
 const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
 const shot=async name=>page.screenshot({path:path.join(OUT,name+'.png'),animations:'disabled'});
 try{
  await page.setViewportSize({width:1400,height:950});
  await page.evaluate(()=>window.DeckStartup.all());
  const streams=await page.evaluate(async()=>{
   const out=[];
   for(const login of ['zackrawrr','livedan']){
    const stream=await window.deck.twitchPublic({op:'stream',login});
    const user=await window.deck.twitchPublic({op:'user',login});
    out.push({url:'https://www.twitch.tv/'+login,login,stream,user});
   }
   return out;
  });
  fs.writeFileSync(path.join(OUT,'real-streams.json'),JSON.stringify(streams,null,2));
  console.log('REAL STREAMS '+JSON.stringify(streams.map(({login,stream,user})=>({login,live:stream.live,title:stream.title,viewers:stream.viewers,thumb:stream.thumb,avatar:!!user.avatar}))));
  await page.evaluate(streams=>{
   const host=document.createElement('section');host.id='qaLivePreviewSource';host.style.cssText='position:fixed;left:24px;top:160px;z-index:1000;width:280px;padding:12px;background:var(--bg-raised)';
   const head=document.createElement('div');head.className='lg-head';head.dataset.lgKey='qa-live';head.tabIndex=0;head.dataset.tip='Live streams · 2 items';head.dataset.tipFoot='Click to show · Alt+click: every section';head.innerHTML='<span class="lg-name">Live streams</span>';host.append(head);
   head._lgItems=streams.map(({url,login})=>{const row=document.createElement('div');row.className='chip';row.dataset.url=url;row.dataset.tipUrl=url;row.dataset.dragUrl=url;row.innerHTML='<span class="label">'+login+'</span>';host.append(row);return row;});
   document.body.append(host);
  },streams);
  await page.locator('#qaLivePreviewSource .lg-head').hover();
  await page.locator('#deckFloatTip.show.section-preview').waitFor();
  await page.waitForTimeout(2500);
  await page.screenshot({path:path.join(OUT,process.env.DECK_PREVIEW_BASELINE?'before.png':'livestream-preview.png'),animations:'disabled'});
  const state=await page.locator('#deckFloatTip').evaluate(el=>({text:el.innerText,rows:[...el.querySelectorAll('.section-preview-row')].map(row=>({url:row.dataset.url,image:row.querySelector('img')?.src.startsWith('data:')?'proxied image':row.querySelector('img')?.src,loaded:row.querySelector('img')?.naturalWidth})),detail:el.querySelector('.section-video-preview')?.innerText,detailImages:[...el.querySelectorAll('.section-video-preview img')].map(im=>({src:im.src.startsWith('data:')?'proxied image':im.src,loaded:im.naturalWidth})),bounds:el.getBoundingClientRect().toJSON()}));
  fs.writeFileSync(path.join(OUT,process.env.DECK_PREVIEW_BASELINE?'before.json':'verification.json'),JSON.stringify({state,errors},null,2));
  await check('reported channel group loads real artwork and offline channel metadata',async()=>{
   assert.ok(state.rows[0].loaded>0,'Livestream group row has no loaded thumbnail');
   assert.ok(state.detail?.includes('followers'),'Livestream detail has no channel metadata');
   assert.ok(state.detailImages.some(im=>im.loaded>0),'Livestream detail has no loaded artwork');
   if(!streams[0].stream.live)assert.ok(state.detail.includes('Offline'));
  });
  const candidates=await page.evaluate(()=>[...document.querySelectorAll('.dk-home-card:has(.dk-home-live)')].map(el=>el.dataset.url).filter(url=>/twitch\.tv\//.test(url)));
  let live;
  for(const url of [...new Set(candidates)].slice(0,3)){
   const result=await page.evaluate(async url=>({url,...await window.deck.chanPreview({platform:'twitch',ref:new URL(url).pathname.slice(1)})}),url);
   if(result.ok&&result.live){live=result;break;}
  }
  assert.ok(live?.live?.thumb,'No real live Twitch fixture available');
  let kick,kickRef;
  for(const ref of ['xqc','destiny']){kick=await page.evaluate(ref=>window.deck.chanPreview({platform:'kick',ref}),ref);if(kick.ok){kickRef=ref;break;}}
  fs.writeFileSync(path.join(OUT,'real-channels.json'),JSON.stringify({twitch:live,kick},null,2));
  await check('live group row and detail show actual thumbnail, title, category and viewers',async()=>{
   await page.evaluate(live=>{const host=document.getElementById('qaLivePreviewSource'),row=document.createElement('div');row.className='chip';row.dataset.url=live.url;row.dataset.tipUrl=live.url;row.dataset.dragUrl=live.url;row.innerHTML='<span class="label">'+live.name+'</span>';host.append(row);const head=host.querySelector('.lg-head');head._lgItems.push(row);document.dispatchEvent(new Event('deck-hide-tooltip'));},live);
   await page.mouse.move(700,100);await page.locator('#qaLivePreviewSource .lg-head').hover();
   const liveRow=page.locator('#deckFloatTip .section-preview-row[data-url="'+live.url+'"]');
   await page.waitForFunction(url=>document.querySelector('#deckFloatTip .section-preview-row[data-url="'+url+'"] img')?.naturalWidth>0,live.url);
   await liveRow.hover();await page.waitForFunction(title=>document.querySelector('.section-video-preview')?.innerText.includes(title),live.live.title);
   await page.waitForFunction(()=>document.querySelector('.section-video-preview .mt-liverow img')?.naturalWidth>0);
   const detail=await page.locator('.section-video-preview').innerText();assert.ok(detail.includes('LIVE'));assert.ok(detail.includes('watching'));if(live.live.game)assert.ok(detail.includes(live.live.game));await shot('live-stream-metadata');
  });
  await check('switching rows keeps the selected stream through later metadata events',async()=>{
   const first=page.locator('#deckFloatTip .section-preview-row').first();await first.hover();await page.waitForFunction(()=>document.querySelector('.section-video-preview')?.dataset.url==='https://www.twitch.tv/zackrawrr');
   await page.evaluate(url=>window.dispatchEvent(new CustomEvent('deck-media-info',{detail:{urls:[url]}})),live.url);
   assert.equal(await page.locator('.section-video-preview').getAttribute('data-url'),streams[0].url);
   await first.locator('.section-preview-queue').focus();assert.equal(await page.locator('.section-video-preview').getAttribute('data-url'),streams[0].url);
   await shot('offline-stream-metadata');
  });
  await check('pinned group, member selection and queue toggling survive metadata refresh',async()=>{
   await page.locator('.deck-tip-pin').click();await page.locator('.di-preview-select').click();await page.locator('[data-preview-select]').first().check();
   const first=page.locator('#deckFloatTip .section-preview-queue').first();const pressed=await first.getAttribute('aria-pressed');await first.click();await page.evaluate(url=>window.__deck25.qaVinfoSeed(url,{channel:'zackrawrr',desc:'Metadata refresh'}),streams[0].url);await page.waitForTimeout(250);
   assert.equal(await page.locator('[data-preview-select]').first().isChecked(),true);assert.notEqual(await page.locator('#deckFloatTip .section-preview-queue').first().getAttribute('aria-pressed'),pressed);await page.locator('#deckFloatTip .section-preview-queue').first().click();
  });
  await check('persistent inspector loads the same live metadata',async()=>{
   await page.evaluate(live=>window.DeckInspector.open({id:'live-preview',label:'Live stream',scope:'queue',items:[{url:live.url,label:live.name,key:live.url}]}),live);
   await page.waitForFunction(title=>document.querySelector('#deckInspector .di-detail')?.innerText.includes(title),live.live.title);await shot('live-inspector');await page.evaluate(()=>window.DeckInspector.close());
  });
  if(kick.ok)await check('Kick group loads provider artwork and stream facts',async()=>{
   await page.evaluate(({kick,ref})=>{const host=document.getElementById('qaLivePreviewSource'),row=document.createElement('div');row.className='chip';row.dataset.url='https://kick.com/'+ref;row.dataset.tipUrl=row.dataset.url;row.dataset.dragUrl=row.dataset.url;row.innerHTML='<span class="label">'+kick.name+'</span>';host.append(row);host.querySelector('.lg-head')._lgItems.push(row);document.dispatchEvent(new Event('deck-hide-tooltip'));},{kick,ref:kickRef});
   await page.mouse.move(700,100);await page.locator('#qaLivePreviewSource .lg-head').hover();const row=page.locator('#deckFloatTip .section-preview-row[data-url="https://kick.com/'+kickRef+'"]');await row.hover();await page.waitForFunction(ref=>document.querySelector('.section-video-preview')?.dataset.url==='https://kick.com/'+ref,kickRef);
   await page.waitForFunction(ref=>document.querySelector('#deckFloatTip .section-preview-row[data-url="https://kick.com/'+ref+'"] img')?.naturalWidth>0,kickRef);if(kick.live)assert.ok((await page.locator('.section-video-preview').innerText()).includes(kick.live.title));await shot('kick-stream-metadata');
  });
  await check('narrow window and hard reload retain usable previews',async()=>{
   await page.evaluate(()=>{document.activeElement?.blur();document.dispatchEvent(new Event('deck-hide-tooltip'));});await page.mouse.move(550,60);await page.setViewportSize({width:600,height:800});await page.locator('#qaLivePreviewSource .lg-head').focus();await page.keyboard.press('?');await page.waitForTimeout(250);const rect=await page.locator('#deckFloatTip').boundingBox();assert.ok(rect.x>=0&&rect.x+rect.width<=601&&rect.y>=0&&rect.y+rect.height<=801);await shot('live-preview-narrow');
   await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);await page.evaluate(()=>window.DeckStartup.all());
   await page.evaluate(url=>{const button=document.createElement('button');button.id='qaLiveSingle';button.dataset.tipUrl=url;button.textContent='Live stream preview';button.style.cssText='position:fixed;top:150px;left:50px;z-index:1000';document.body.append(button);},live.url);
   await page.locator('#qaLiveSingle').hover();await page.waitForFunction(title=>document.querySelector('#deckFloatTip .mt-liverow')?.innerText.includes(title),live.live.title);await shot('live-preview-reloaded');
  });
  await check('normal Media queue group loads and switches real livestream metadata',async()=>{
   await page.setViewportSize({width:1400,height:950});await page.evaluate(({live,streams})=>{document.dispatchEvent(new Event('deck-hide-tooltip'));document.getElementById('qaLiveSingle').remove();window.__deck25.queueClear();for(const item of [...streams,{url:live.url,login:live.name}])window.__deck25.queueAdd(item.url,item.login);window.__deck25.listGroupMode('queue','platform');const body=document.body;if(body.classList.contains('queue-hidden')||body.classList.contains('queue-rail'))document.getElementById('queueToggleBtn').click();},{live,streams});
   const head=page.locator('#queueList > .lg-head.lg-plat').filter({hasText:'Twitch'}).first();await head.hover();await page.locator('#deckFloatTip.show.section-preview').waitFor();
   const row=page.locator('#deckFloatTip .section-preview-row[data-url="'+live.url+'"]');await row.hover();await page.waitForFunction(title=>document.querySelector('.section-video-preview')?.innerText.includes(title),live.live.title);await page.waitForFunction(()=>document.querySelector('.section-video-preview .mt-liverow img')?.naturalWidth>0);await shot('queue-live-metadata');await page.locator('#deckFloatTip').screenshot({path:path.join(OUT,'verified-preview-card.png'),animations:'disabled'});
  });
  assert.deepEqual(errors,[]);
  assert.deepEqual(artifacts(),before);fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({passed:checks.length,checks,state,errors,artifactsUnchanged:true,artifacts:before,kickAvailable:!!kick.ok},null,2));
 }catch(error){await shot('failure').catch(()=>{});fs.writeFileSync(path.join(OUT,'failure.json'),JSON.stringify({error:error.stack,checks,errors},null,2));throw error;
 }finally{await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
