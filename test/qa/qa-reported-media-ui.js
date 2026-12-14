'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),cp=require('node:child_process');
const {launch,OUT}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
(async()=>{
  const profile=path.join(OUT,'profile-'+(process.env.DECK_EDITION||'standard'));
  fs.mkdirSync(profile,{recursive:true});
  const storage=path.join(process.env.APPDATA,'Deck','Local Storage');
  if(!fs.existsSync(path.join(profile,'Local Storage')))fs.cpSync(storage,path.join(profile,'Local Storage'),{recursive:true,filter:p=>path.basename(p)!=='LOCK'});
  const realTranscript=path.resolve('test/output/current/real-transcription');if(fs.existsSync(realTranscript))fs.cpSync(realTranscript,path.join(profile,'transcripts'),{recursive:true});
  const {app,page,errors}=await launch({profile}),checks=[];
  const check=async(name,run)=>{try{await run();checks.push({name,ok:true});console.log('PASS '+name);}catch(error){checks.push({name,ok:false,error:error.message});console.log('FAIL '+name+': '+error.message);}};
  try{
    await page.setViewportSize({width:2000,height:900});
    await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));
    await check('home shelves fill the available empty-slot width with real saved items',async()=>{
      await page.waitForSelector('.dk-home',{timeout:20000});
      const fit=await page.locator('.dk-home').first().evaluate(el=>({width:el.clientWidth,slot:el.closest('.dk-empty').clientWidth,cards:el.querySelectorAll('.dk-home-card').length,rows:[...el.querySelectorAll('.dk-home-row')].map(row=>Number(row.dataset.homeRows)||1),overflow:el.closest('.dk-empty').scrollHeight-el.closest('.dk-empty').clientHeight}));
      await page.screenshot({path:path.join(OUT,'home.png')});assert.ok(fit.cards>0);assert.ok(fit.width>=fit.slot*.85&&(fit.rows.length>=3||fit.rows.some(rows=>rows>1)||fit.cards<=Math.floor(fit.width/178))&&fit.overflow<=1,JSON.stringify(fit));
    });
    await page.setViewportSize({width:1280,height:850});
    const media=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'));assert.ok(fs.existsSync(media));
    await page.evaluate(async url=>{await window.__deck25.loadUrlSlot(url,0);},'file:///'+media.replace(/\\/g,'/'));
    await page.waitForFunction(()=>document.querySelector('video.nv-main')?.videoWidth>0,null,{timeout:90000});
    await page.evaluate(()=>{const v=document.querySelector('video.nv-main');v.pause();v.currentTime=100;});await page.waitForFunction(()=>{const v=document.querySelector('video.nv-main');return v&&!v.seeking&&Math.abs(v.currentTime-100)<1;},null,{timeout:30000});
    await check('aspect ratio changes persist while the playback menu stays open',async()=>{
      await page.evaluate(()=>window.__deck25.plMenu(0));
      const select=page.locator('.pl-menu select[data-k=aspect]');await select.focus();await select.dispatchEvent('pointerdown',{button:0});
      await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('deck-menu-pointer',{x:3,y:3,at:Date.now()}));await page.waitForTimeout(100);
      assert.equal(await page.locator('.pl-menu').count(),1,'a native option click must not dismiss its owning menu');
      for(const aspect of ['4:3','1:1','16:9','fill','default']){
        await page.locator('.pl-menu select[data-k=aspect]').selectOption(aspect);await page.waitForTimeout(600);
        const state=await page.evaluate(()=>{const v=document.querySelector('video.nv-main');return {menu:!!document.querySelector('.pl-menu'),aspect:v._plGeom?.aspect,transform:v.style.transform,w:v.videoWidth,h:v.videoHeight};});
        assert.equal(state.menu,true,JSON.stringify(state));assert.equal(state.aspect,aspect);if(aspect==='4:3'||aspect==='1:1')assert.match(state.transform,/scale/);
      }
      await page.locator('.pl-menu select[data-k=aspect]').selectOption('4:3');await page.screenshot({path:path.join(OUT,'aspect-menu.png')});
      await page.mouse.click(3,3);await page.waitForFunction(()=>!document.querySelector('.pl-menu'));
    });
    await check('real Nocturne transcription view remains actionable after engine changes',async()=>{
      await page.evaluate(async target=>{document.querySelectorAll('.pl-menu').forEach(el=>el.remove());await window.__deck25.localTranscriptOpen(target,0);},media);
      for(let attempt=0;attempt<5;attempt++){await page.locator('#ltEngine').selectOption('ai');await page.locator('#ltEngine').selectOption('offline');await page.waitForTimeout(150);}
      await page.waitForTimeout(600);
      const state=await page.locator('#ltStart').evaluate(el=>({disabled:el.disabled,status:document.querySelector('#ltStatus').textContent,capability:document.querySelector('#ltCapability').textContent}));
      await page.screenshot({path:path.join(OUT,'transcription.png')});assert.equal(state.disabled,false,JSON.stringify(state));
    });
    await check('chapter browser renders timestamped sections from the real Nocturne transcript',async()=>{
      await page.locator('#ltClose').click();
      const data=JSON.parse(cp.execFileSync(process.env.DECK_FFPROBE||'ffprobe',['-v','error','-show_chapters','-of','json',media],{encoding:'utf8',windowsHide:true}));
      let chapters=(data.chapters||[]).map(chapter=>({t:Number(chapter.start_time),end:Number(chapter.end_time),title:chapter.tags?.title||'Chapter '+(chapter.id+1)}));
      if(!chapters.length){const root=path.resolve('test/output/current/real-transcription');const transcript=fs.readdirSync(root).filter(name=>fs.statSync(path.join(root,name)).isDirectory()).map(name=>path.join(root,name,'result.json')).filter(file=>fs.existsSync(file)).map(file=>JSON.parse(fs.readFileSync(file))).find(result=>result.segments.length>100);assert.ok(transcript,'Use the completed real-file transcript');const cues=transcript.segments;chapters=[0,1,2].map(index=>cues[Math.floor(index*cues.length/3)]).map(cue=>({t:cue.t,title:cue.text}));}
      await page.evaluate(chapters=>{window.__deck25.chapterBrowserSetNative(0,chapters);window.__deck25.chapterBrowserOpen(0);},chapters);
      await page.waitForFunction(()=>document.querySelector('#chaptersModal [data-preview=ready]'),null,{timeout:30000});
      assert.equal(await page.locator('#chaptersModal .cp-row').count(),chapters.length);await page.mouse.move(3,3);await page.screenshot({path:path.join(OUT,'chapter-popup.png')});await page.locator('#chaptersClose').click();
    });
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});
    assert.deepEqual(errors,[]);if(checks.some(x=>!x.ok))process.exitCode=1;
  } finally {fs.writeFileSync(path.join(OUT,'ui-results.json'),JSON.stringify({at:new Date().toISOString(),checks,errors},null,2));await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
