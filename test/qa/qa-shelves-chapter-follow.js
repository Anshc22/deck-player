'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch,OUT}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
(async()=>{
  const profile=path.resolve(process.env.DECK_TEST_PROFILE||path.join(OUT,'profile-standard'));fs.mkdirSync(profile,{recursive:true});
  if(!fs.existsSync(path.join(profile,'Local Storage')))fs.cpSync(path.join(process.env.APPDATA,'Deck','Local Storage'),path.join(profile,'Local Storage'),{recursive:true,filter:p=>path.basename(p)!=='LOCK'});
  const {app,page,errors}=await launch({profile}),checks=[];
  const check=async(name,run)=>{try{await run();checks.push({name,ok:true});console.log('PASS '+name);}catch(e){checks.push({name,ok:false,error:e.message});console.log('FAIL '+name+': '+e.message);}};
  const shot=async name=>{await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:path.join(OUT,name+'.png')});};
  try{
    await page.setViewportSize({width:2000,height:1000});await page.waitForSelector('.dk-home-card');
    await check('shelves use a bounded set of readable cards with arrows beside thumbnails',async()=>{
      const measurements=await page.locator('.dk-home-sec').evaluateAll(secs=>secs.map(sec=>{const row=sec.querySelector('.dk-home-row'),cards=[...row.children].filter(c=>!c.classList.contains('dk-home-off')),pic=cards[0].querySelector('.dk-home-th').getBoundingClientRect(),arrow=sec.querySelector('.next').getBoundingClientRect();return {key:sec.dataset.homeSec,visible:cards.length,width:pic.width,capacity:+sec.dataset.homeCols,offset:arrow.height?Math.abs(arrow.y+arrow.height/2-(pic.y+pic.height/2)):0,rows:new Set(cards.map(c=>Math.round(c.getBoundingClientRect().top))).size};}));
      await shot('shelves');console.log(JSON.stringify(measurements));assert.ok(measurements.every(m=>m.rows===1&&m.width>=170&&m.visible<=8&&m.offset<3),JSON.stringify(measurements));
    });
    await check('shelf pages do not repeat cards and stay aligned after resize',async()=>{
      await page.setViewportSize({width:1100,height:1000});await page.waitForTimeout(500);
      const sec=page.locator('[data-home-sec=cont]');const seen=new Set();
      for(let pageIndex=0;pageIndex<40;pageIndex++){
        const urls=await sec.locator('.dk-home-card:not(.dk-home-off)').evaluateAll(cards=>cards.map(c=>c.dataset.url));
        for(const url of urls){assert.ok(!seen.has(url),'Repeated page item '+url);seen.add(url);}
        if(await sec.locator('.dk-home-arrow.next').isDisabled())break;
        await sec.locator('.dk-home-arrow.next').click();await page.waitForTimeout(300);
      }
      assert.ok(seen.size>3);await page.setViewportSize({width:2000,height:1000});await page.waitForTimeout(500);
    });
    await page.setViewportSize({width:1280,height:900});
    await check('Categories remains inside the queue header at 232px',async()=>{
      await page.evaluate(()=>document.body.classList.remove('queue-hidden','queue-rail'));await page.waitForSelector('#queuePanel .gm-open');
      const fit=await page.locator('#queuePanel').evaluate(panel=>{panel.style.setProperty('width','232px','important');panel.style.setProperty('max-width','232px','important');panel.style.setProperty('flex-basis','232px','important');const head=panel.querySelector('.q-head');return [...head.children].filter(c=>c.getClientRects().length&&getComputedStyle(c).display!=='none').map(c=>({text:c.textContent,inside:c.getBoundingClientRect().right<=panel.getBoundingClientRect().right+1}));});await shot('queue');assert.ok(fit.every(c=>c.inside),JSON.stringify(fit));
      for(const width of [190,280]){await page.locator('#queuePanel').evaluate((panel,width)=>{for(const property of ['width','max-width','flex-basis'])panel.style.setProperty(property,width+'px','important');},width);await page.waitForTimeout(200);assert.equal(await page.locator('#queuePanel .gm-open').evaluate(el=>el.getBoundingClientRect().right<=el.closest('#queuePanel').getBoundingClientRect().right+1),true);}
    });
    await check('expanded channel VOD rows use video thumbnails',async()=>{
      await page.evaluate(()=>window.__deck25.historyStatsOpen());await page.waitForSelector('.hist-channel');
      const result=await page.evaluate(()=>{for(const d of document.querySelectorAll('.hist-channel'))d.open=true;return window.__deck25.historyStats().streams.filter(s=>/twitch.tv\/videos\//.test(s.url)).map(s=>({url:s.url,title:s.title}));});
      await page.waitForTimeout(500);console.log('Twitch VOD entries '+result.length);assert.ok(result.length,'Real profile must include Twitch VOD history');
      const candidates=page.locator('.hs-stream[data-drag-url*="twitch.tv/videos/"]');
      let loaded=0;
      for(let i=0;i<Math.min(6,await candidates.count());i++){
        const row=candidates.nth(i);await row.scrollIntoViewIfNeeded();
        await row.locator('.hist-thumb').waitFor({state:'attached',timeout:10000}).catch(()=>{});
        const image=await row.locator('.hist-thumb').evaluateAll(images=>images.some(im=>im.complete&&im.naturalWidth>0&&!im.src.startsWith('data:')));if(image){loaded++;await shot('history-vod');break;}
      }
      assert.ok(loaded,'Visible real VOD rows must load available artwork');
      await page.evaluate(()=>window.__deck25.uaClose('fxModal'));
    });
    // Always dismiss the stats window if a preceding assertion failed.
    await page.evaluate(()=>window.__deck25.uaClose('fxModal'));
    const target='https://www.youtube.com/watch?v=efU6PNsXG6E';
    await page.evaluate(url=>window.__deck25.loadUrlSlot(url,0),target);await page.waitForTimeout(1500);
    await check('home Up next uses the sidebar recommendation results while the sidebar remains hidden',async()=>{
      const hidden=await page.locator('#relatedPanel').evaluate(el=>el.style.display==='none');
      await page.evaluate(()=>window.__deck25.contentFetch(0));
      const shared=await page.evaluate(()=>{const related=window.__deck25.contentItems().filter(item=>item.url&&!item.info),home=window.__deck25.homeUpNext();return {related:related.length,home:home.length,shared:home.filter(item=>related.some(other=>other.url===item.url)).length};});
      console.log('Shared suggestions '+JSON.stringify(shared));assert.ok(shared.related>0&&shared.shared>0);if(hidden)assert.equal(await page.locator('#relatedPanel').evaluate(el=>el.style.display==='none'),true);
    });
    await check('reported YouTube video supplies timestamp previews',async()=>{
      const data=await page.evaluate(()=>window.deck.ytVideoDetails('efU6PNsXG6E'));console.log('YouTube details '+JSON.stringify({ok:data.ok,title:data.title,chapters:data.chapters?.length,storyboard:!!data.sbSpec,error:data.error}));
      fs.writeFileSync(path.join(OUT,'youtube-details.json'),JSON.stringify(data,null,2));
      const board=await page.evaluate(()=>window.deck.ytStoryboards('efU6PNsXG6E'));assert.ok(board.ok&&board.sbSpec,'Independent storyboard endpoint must work');
      await page.evaluate(()=>window.__deck25.chapterBrowserOpen(0));await page.waitForSelector('#chaptersModal .cp-row',{timeout:45000});await page.waitForFunction(title=>document.querySelector('.cp-video-title')?.textContent===title,data.title,{timeout:45000});await page.waitForFunction(()=>document.querySelector('#chaptersModal [data-preview=ready]'),null,{timeout:25000});await shot('chapters-youtube');
    });
    await check('chapter browser is compact and allows outside interaction',async()=>{
      if(!await page.locator('#chaptersModal').count())await page.evaluate(()=>window.__deck25.chapterBrowserOpen(0));
      const fit=await page.locator('#chaptersModal').evaluate(bd=>{const r=bd.firstElementChild.getBoundingClientRect();return {width:r.width,height:r.height,backdrop:getComputedStyle(bd).pointerEvents,modal:bd.firstElementChild.getAttribute('aria-modal')};});assert.ok(fit.width<=500&&fit.height<=495,JSON.stringify(fit));assert.equal(fit.modal,'false');
      await page.locator('#urlInput').click({timeout:3000});assert.equal(await page.locator('#chaptersModal').count(),1);await shot('chapters-compact');
    });
    await check('chapter browser follows replacement videos and survives an empty slot',async()=>{
      await page.evaluate(()=>window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=jfKfPfyJRdk',0));
      await page.waitForFunction(()=>window.__deck25.chapterBrowserInfo()?.url==='https://www.youtube.com/watch?v=jfKfPfyJRdk',null,{timeout:15000}).catch(async e=>{console.log('FOLLOW '+JSON.stringify(await page.evaluate(()=>({chapter:window.__deck25.chapterBrowserInfo(),slot:window.__deck25.slotState(0),text:document.querySelector('#chaptersModal')?.textContent}))));throw e;});
      await page.waitForFunction(()=>document.querySelector('#chaptersModal .cp-empty')&&!/Loading/.test(document.querySelector('#chaptersModal .cp-empty').textContent),null,{timeout:30000});
      assert.equal(await page.locator('#chaptersModal .cp-row').count(),0,'Never reuse the previous video chapters when the new video has none');await shot('chapters-no-transcript');
      await page.evaluate(()=>window.__deck25.loadUrlSlot('https://www.twitch.tv/caedrel',0));
      await page.waitForFunction(()=>/Live stream/.test(document.querySelector('#chaptersModal .cp-empty')?.textContent||''),null,{timeout:15000});
      assert.equal(await page.locator('#chaptersModal .cp-row').count(),0);await shot('chapters-live');
      await page.evaluate(()=>window.__deck25.closeSlot(0));await page.waitForFunction(()=>window.__deck25.chapterBrowserInfo()?.url==='');
      assert.match(await page.locator('#chaptersModal .cp-empty').innerText(),/Load a video/);

    });
    await check('native chapters load into the same panel without changing playback and manual close persists',async()=>{
      const file=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'));assert.ok(fs.existsSync(file));
      const url='file:///'+file.replace(/\\/g,'/');await page.evaluate(url=>window.__deck25.loadUrlSlot(url,0),url);
      await page.waitForFunction(()=>document.querySelector('video.nv-main')?.videoWidth>0,null,{timeout:60000});
      await page.evaluate(()=>document.querySelector('video.nv-main').pause());
      await page.waitForFunction(()=>window.__deck25.chapterBrowserInfo()?.url.startsWith('file:'));
      const root=path.resolve('test/output/current/real-transcription');
      const result=fs.readdirSync(root).filter(name=>fs.statSync(path.join(root,name)).isDirectory()).map(name=>path.join(root,name,'result.json')).filter(fs.existsSync).map(name=>JSON.parse(fs.readFileSync(name))).find(result=>result.segments?.length>100);assert.ok(result);
      const chapters=[0,1,2].map(i=>result.segments[Math.floor(i*result.segments.length/3)]).map(cue=>({t:cue.t,title:cue.text}));
      await page.evaluate(chapters=>window.__deck25.chapterBrowserSetNative(0,chapters),chapters);
      await page.waitForFunction(()=>document.querySelector('#chaptersModal [data-preview=ready]'),null,{timeout:30000});
      assert.equal(await page.locator('#chaptersModal .cp-row').count(),3);assert.equal(await page.locator('video.nv-main').evaluate(v=>v.paused),true);await shot('chapters-native');
      await page.locator('#chaptersSearch').fill('nothing matches this phrase');assert.match(await page.locator('.cp-empty').innerText(),/No chapters match/);await page.locator('#chaptersSearch').fill('');
      await page.setViewportSize({width:480,height:800});assert.equal(await page.locator('#chaptersModal .cp-modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await shot('chapters-narrow');
      await page.locator('#chaptersClose').click();await page.evaluate(()=>window.__deck25.closeSlot(0));await page.waitForTimeout(700);assert.equal(await page.locator('#chaptersModal').count(),0);
    });
    await page.setViewportSize({width:2000,height:1100});await page.waitForSelector('.dk-home');await page.waitForTimeout(1500);await shot('shelves-final');
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});assert.deepEqual(errors,[]);
  }finally{fs.writeFileSync(path.join(OUT,'results.json'),JSON.stringify({checks,errors},null,2));await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();}
  if(checks.some(c=>!c.ok))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
