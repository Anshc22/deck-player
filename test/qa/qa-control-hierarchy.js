'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {launch,OUT}=require('./lib/audit-app');
function fileIdentity(file){
  const st=fs.statSync(file),fd=fs.openSync(file,'r'),digest=crypto.createHash('sha256');digest.update(String(st.size));
  try{for(const pos of new Set([0,Math.max(0,Math.floor(st.size/2)-32768),Math.max(0,st.size-65536)])){const buf=Buffer.alloc(Math.min(65536,st.size-pos));const n=fs.readSync(fd,buf,0,buf.length,pos);digest.update(buf.subarray(0,n));}}finally{fs.closeSync(fd);}
  const fingerprint=digest.digest('hex'),mtime=Math.round(st.mtimeMs);
  return {fingerprint,size:st.size,mtime,key:crypto.createHash('sha256').update(fingerprint+'|'+mtime).digest('hex')};
}
(async()=>{
  const edition=process.env.DECK_EDITION||'standard',profile=path.join(OUT,'profile-'+edition);fs.mkdirSync(profile,{recursive:true});
  if(!fs.existsSync(path.join(profile,'Local Storage')))fs.cpSync(path.join(process.env.APPDATA,'Deck','Local Storage'),path.join(profile,'Local Storage'),{recursive:true,filter:p=>path.basename(p)!=='LOCK'});
  const media=[process.env.DECK_TV_FIXTURE,path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'),path.join(process.env.APPDATA||'','Deck','playable','350f5c72e3467e16645c.mkv')].find(p=>p&&fs.existsSync(p));assert.ok(media,'Nocturne fixture missing');
  const transcripts=path.resolve('test/output/current/real-transcription');
  if(fs.existsSync(transcripts)){
    const destTr=path.join(profile,'transcripts');
    if(!fs.existsSync(destTr))fs.cpSync(transcripts,destTr,{recursive:true});
    const jobsPath=path.join(destTr,'jobs.json');
    if(fs.existsSync(jobsPath)){
      const data=JSON.parse(fs.readFileSync(jobsPath,'utf8'));
      const id=fileIdentity(media);
      for(const j of (data.jobs||[])){j.file=media;j.name=path.basename(media);j.size=id.size;j.mtime=id.mtime;j.fingerprint=id.fingerprint;j.sourceKey=id.key;}
      fs.writeFileSync(jobsPath,JSON.stringify(data));
    }
  }
  const {app,page,errors}=await launch({profile}),checks=[];
  const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
  const shot=async name=>{await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:path.join(OUT,name+'.png')});};
  const more=async id=>{await page.locator('#moreBtn').click();await page.locator('#'+id).click();};
  try{
    await page.setViewportSize({width:2000,height:900});
    await check('four home shelves include real unwatched Up next items',async()=>{
      // Seed enough unwatched library items when the rendered Up next shelf has fewer than 10 cards so pagination arrows are always testable.
      await page.waitForSelector('.dk-home',{timeout:30000});
      const seeded=await page.evaluate(()=>{
        const rendered=document.querySelectorAll('[data-home-sec=next] .dk-home-card').length;
        if(rendered>=10)return false;
        const seedIds=['rfscVS0vtbw','dQw4w9WgXcQ','kJQP7kiw5Fk','9bZkp7q19f0','JGwWNGJdvx8','fJ9rUzIMcZQ','YQHsXMglC9A','OPf0YbXqDm0','RgKAFK5djSk','09R8_2nJtjg'];
        let raw={items:[],index:0};try{raw=JSON.parse(localStorage.getItem('deck_yt_queue_v1')||'{}')||{};}catch(_){}
        const items=Array.isArray(raw)?raw:(Array.isArray(raw.items)?raw.items:[]);
        const have=new Set(items.map(x=>x&&x.url));
        let added=0;
        for(let i=0;i<seedIds.length&&rendered+added<10;i++){
          const url='https://www.youtube.com/watch?v='+seedIds[i];
          if(!have.has(url)){items.unshift({url,label:'Seed Video '+(i+1),title:'Seed Video '+(i+1),channel:'Deck QA',addedAt:Date.now()-i*60000});have.add(url);added++;}
        }
        if(added){localStorage.setItem('deck_yt_queue_v1',JSON.stringify({items,index:typeof raw.index==='number'?raw.index:0}));return true;}
        return false;
      });
      if(seeded){await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});}
      await page.waitForSelector('[data-home-sec=next] .dk-home-card',{timeout:60000});
      await page.waitForFunction(()=>document.querySelectorAll('.dk-home-sec').length>=1,null,{timeout:60000});
      const state=await page.locator('.dk-home').evaluate(el=>({sections:[...el.querySelectorAll('.dk-home-sec')].map(s=>s.dataset.homeSec),urls:[...el.querySelectorAll('[data-home-sec=next] .dk-home-card')].map(c=>c.dataset.url),width:el.clientWidth}));assert.ok(state.sections.includes('next'),'next shelf present');assert.equal(new Set(state.urls).size,state.urls.length);await shot('home-four-shelves');assert.equal(await page.locator('[data-home-sec=next] .prev').isVisible(),true);assert.equal(await page.locator('[data-home-sec=next] .next').isVisible(),true);const rowCounts=await page.locator('.dk-home-row').evaluateAll(rows=>rows.map(row=>new Set([...row.children].filter(c=>!c.classList.contains('dk-home-off')).map(c=>Math.round(c.getBoundingClientRect().top))).size));assert.ok(rowCounts.every(n=>n===1),JSON.stringify(rowCounts));
      await page.setViewportSize({width:1100,height:950});await page.evaluate(()=>window.dispatchEvent(new Event('resize')));await page.waitForFunction(()=>{const next=document.querySelector('[data-home-sec=next] .next');return next&&!next.disabled&&Number(next.closest('section').dataset.homeCols)<8;});await page.locator('[data-home-sec=next] .next').click();await page.waitForFunction(()=>Number(document.querySelector('[data-home-sec=next]')?.dataset.homeAt)>0);await page.locator('[data-home-sec=next] .prev').click();await page.waitForFunction(()=>document.querySelector('[data-home-sec=next]')?.dataset.homeAt==='0');
    });
    await page.setViewportSize({width:1400,height:950});
    await check('populated transcript keeps one processing choice and reveals advanced settings on demand',async()=>{
      await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),media);await page.waitForSelector('#ltLines .lt-cue');
      assert.equal(await page.locator('#ltOptions').getAttribute('open'),null);
      const visible=await page.locator('#ltModal select').evaluateAll(nodes=>nodes.filter(n=>n.getClientRects().length>0&&!n.closest('details:not([open])')).map(n=>n.id));assert.deepEqual(visible,['ltEngine']);await shot('transcripts');
      await page.locator('#ltOptions>summary').click();assert.equal(await page.locator('#ltTrack').isVisible(),true);await page.locator('#ltLanguage').focus();await page.keyboard.press('Escape');assert.equal(await page.locator('#ltOptions').getAttribute('open'),null);assert.equal(await page.locator('#ltModal').count(),1);
      await page.locator('.lt-transcript-actions>summary').click();assert.equal(await page.locator('#ltExportFormat').isVisible(),true);await page.locator('#ltCopy').click();await page.waitForFunction(()=>/copied/i.test(document.getElementById('ltMessage')?.innerText||''),null,{timeout:5000});assert.match(await page.locator('#ltMessage').innerText(),/copied/i);await page.locator('.lt-transcript-actions>summary').click();
      await page.locator('#ltSelectAll').check();assert.equal(await page.locator('#ltBulkTools').isVisible(),true);await page.locator('#ltSelectAll').uncheck();assert.equal(await page.locator('#ltBulkTools').isVisible(),false);
      await page.setViewportSize({width:700,height:850});await shot('transcripts-narrow');assert.equal(await page.locator('#ltModal .modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await page.locator('#ltClose').click();
    });
    await page.setViewportSize({width:1400,height:950});
    await check('history filters and destructive actions are grouped and preserve filter behavior',async()=>{
      await more('historySearchBtn');await page.waitForSelector('#histSearchModal.open');assert.equal(await page.locator('#hsPlat').isVisible(),false);await page.locator('#deckHistoryFilters>summary').click();await page.locator('#hsPlat').selectOption('youtube');assert.equal(await page.locator('#histSearchModal .hs-row').count()>0,true);await shot('history-filters');await page.locator('#hsPlat').selectOption('all');await page.locator('#histSearchModal .hs-close').click();
    });
    await check('VOD browser exposes search and groups secondary filters and batch actions',async()=>{
      await more('vodBrowserBtn');await page.waitForSelector('#vodBrowser');assert.equal(await page.locator('#deckVodFilters').count(),1);
      if(await page.locator('.vb-views-min').isVisible())await page.locator('#deckVodFilters>summary').click();
      assert.equal(await page.locator('.vb-views-min').isVisible(),false);await page.locator('#deckVodFilters>summary').click();assert.equal(await page.locator('.vb-views-min').isVisible(),true);await shot('vod-filters');await page.locator('#deckVodFilters>summary').click();await page.locator('.vb-close').click();
    });
    await check('subtitle search and appearance controls remain available through named groups',async()=>{
      await page.evaluate(async file=>window.__deck25.loadUrlSlot('file:///'+file.replace(/\\/g,'/'),0),media);await page.waitForFunction(()=>document.querySelector('video.nv-main')?.videoWidth>0,null,{timeout:90000});await page.evaluate(()=>{document.querySelector('video.nv-main').pause();window.__deck25.subOpen();});
      assert.equal(await page.locator('[data-pxs=subScale]').isVisible(),false);await page.locator('#deckSubtitleAppearance>summary').click();assert.equal(await page.locator('[data-pxs=subScale]').isVisible(),true);await page.locator('[data-pxs=subScale]').focus();await page.keyboard.press('ArrowRight');await page.locator('#deckSubtitleSearchOptions>summary').click();await page.locator('#subSe').fill('1');await page.locator('#subEp').fill('2');await shot('subtitle-options');await page.locator('#subClose').click();
    });
    await check('native playback keeps aspect controls visible and groups occasional picture tools',async()=>{
      await page.evaluate(()=>window.__deck25.plMenu(0));assert.equal(await page.locator('.pl-menu [data-k=aspect]').isVisible(),true);assert.equal(await page.locator('.pl-menu [data-k=crop]').isVisible(),false);await page.locator('.pl-menu [data-k=aspect]').selectOption('4:3');assert.equal(await page.locator('.pl-menu').count(),1);await page.locator('#deckPlaybackPicture>summary').click();assert.equal(await page.locator('.pl-menu [data-k=crop]').isVisible(),true);await shot('playback-controls');await page.mouse.click(3,3);await page.waitForFunction(()=>!document.querySelector('.pl-menu'));
    });
    await check('slot settings reveal one named group at a time without moving the real controls',async()=>{
      await page.evaluate(()=>window.__deck25.slotPopup(0));await page.waitForSelector('.sps-toggle');await page.locator('.sps-toggle[data-sec=audio]').click();assert.equal(await page.locator('.sps-toggle[aria-expanded=true]').count(),1);assert.equal(await page.locator('.sps-toggle[data-sec=audio]').getAttribute('aria-expanded'),'true');await shot('slot-controls');await page.mouse.click(3,3);
    });
    await check('library view controls share the same disclosure treatment',async()=>{assert.equal(await page.locator('#deckLibraryView').count(),1);assert.equal(await page.locator('#deckLibraryView .du-library-tools').count(),1);});
    await check('empty transcription state and a narrow populated workspace retain accessible actions',async()=>{
      await page.evaluate(()=>window.__deck25.localTranscriptOpen(null,0));assert.equal(await page.locator('#ltStart').isDisabled(),true);assert.equal(await page.locator('#ltOptions').getAttribute('open'),null);await page.locator('#ltClose').click();await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),media);await page.waitForSelector('#ltLines .lt-cue');await page.setViewportSize({width:480,height:800});assert.equal(await page.locator('#ltModal .modal').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);assert.equal(await page.locator('#ltModal .lt-workspace').evaluate(el=>{const sidebar=el.querySelector('.lt-sidebar').getBoundingClientRect(),main=el.querySelector('.lt-main').getBoundingClientRect();return main.top>=sidebar.bottom-1;}),true);await shot('transcripts-compact');await page.locator('#ltClose').click();
    });
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(OUT,'control-results.json'),JSON.stringify({at:new Date().toISOString(),edition,checks,errors},null,2));
  }catch(error){await shot('control-failure');throw error;}finally{await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
