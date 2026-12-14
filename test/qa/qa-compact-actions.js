'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch,OUT}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
(async()=>{
 const profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/shelves-chapters/profile-standard');
 fs.cpSync(path.resolve('test/output/current/real-transcription'),path.join(profile,'transcripts'),{recursive:true});
 const {app,page,errors}=await launch({profile}),checks=[];
 const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
 const shot=async name=>{await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:path.join(OUT,name+'.png')});};
 try{
  await page.setViewportSize({width:1600,height:1000});await page.waitForSelector('.dk-home-card');
  await check('utility actions are compact and named while library navigation and media cards keep text',async()=>{
   await page.waitForSelector('#pasteBtn.dk-compact-action');assert.ok(await page.locator('.dk-compact-action').count()>12);
   const invalid=await page.locator('.dk-compact-action').evaluateAll(buttons=>buttons.filter(b=>!b.getAttribute('aria-label')||!b.querySelector(':scope > svg')||!b.title&&!b.dataset.origTitle&&!b.dataset.deckTipTitle&&!b.dataset.tip).map(b=>b.id||b.textContent));assert.deepEqual(invalid,[]);
   assert.equal(await page.locator('.ux-library-nav .dk-compact-action,.dk-home-card.dk-compact-action').count(),0);
   assert.equal(await page.locator('#pasteBtn').evaluate(b=>getComputedStyle(b).fontSize),'0px');await shot('home-icons');
  });
  await check('menu labels remain readable and dynamic compact actions retain their handlers and names',async()=>{
   await page.locator('#moreBtn').click();assert.equal(await page.locator('#moreMenu .dk-compact-action').count(),0);await shot('menu-labels');await page.locator('#moreBtn').click();
   const result=await page.evaluate(async()=>{
    const group=document.createElement('div');group.className='actions';const modal=document.createElement('div');modal.className='modal';modal.append(group);document.body.append(modal);
    const make=text=>{const b=document.createElement('button');b.textContent=text;group.append(b);return b;};
    let clicks=0;const button=make('Play');button.onclick=()=>clicks++;const csv=make('Export CSV'),json=make('Export JSON'),value=make('1.5x'),keep=make('Save');keep.dataset.keepActionLabel='';const hidden=make('Copy');hidden.hidden=true;const folded=make('Refresh');folded.dataset.duHidden='';const styled=make('Search');styled.style.display='none';
    await new Promise(r=>setTimeout(r,150));button.click();button.textContent='Pause';await new Promise(r=>setTimeout(r,150));
    const data={clicks,name:button.getAttribute('aria-label'),text:button.textContent,compact:button.classList.contains('dk-compact-action'),icon:button.querySelector('.dk-action-icon')?.dataset.actionIcon,kept:[csv,json,value,keep].every(b=>!b.classList.contains('dk-compact-action')),hidden:[hidden,folded,styled].every(b=>getComputedStyle(b).display==='none')};
    modal.remove();return data;
   });assert.deepEqual(result,{clicks:1,name:'Pause',text:'Pause',compact:true,icon:'pause',kept:true,hidden:true});
  });
  await check('history keeps export formats and destructive labels while stream actions use icons',async()=>{
   await page.evaluate(()=>window.__deck25.historyStatsOpen());await page.waitForSelector('.hist-channel');await page.locator('.hist-channel').first().locator('summary').click();await page.waitForSelector('.hs-stream-actions .dk-compact-action');
   assert.equal(await page.locator('.hs-csv.dk-compact-action,.hs-json.dk-compact-action,.hs-clear.dk-compact-action').count(),0);await shot('history-icons');await page.evaluate(()=>window.__deck25.uaClose('fxModal'));
  });
  await check('settings keep section names and field values while utility controls remain accessible',async()=>{
   await page.evaluate(()=>document.getElementById('settingsBtn').click());await page.waitForSelector('#settingsModal.open');
   assert.equal(await page.locator('.set-nav-item.dk-compact-action').count(),0);assert.ok(await page.locator('#settingsModal .dk-compact-action').count()>0);await page.locator('#settingsModal .settings-section').filter({hasText:/Playback/i}).first().click();await shot('settings-icons');await page.evaluate(()=>window.__deck25.uaClose('settingsModal'));
  });
  await check('VOD search uses an icon while search filters keep their values',async()=>{
   await page.evaluate(()=>document.getElementById('vodBrowserBtn').click());await page.waitForSelector('#vodBrowser .vb-go.dk-compact-action');
   await page.locator('#deckVodSearchScope>summary').click();assert.equal(await page.locator('#vodBrowser select.vb-plat').isVisible(),true);assert.ok(await page.locator('.vb-go').getAttribute('aria-label'));await page.locator('.vb-close').click();
  });
  await check('inspector actions use icons without hiding the inspected media title',async()=>{
   assert.equal(await page.evaluate(()=>window.__deck25.inspectorElement('.dk-home-card')),true);await page.waitForSelector('#deckInspector.show .di-item-actions .dk-compact-action');
   assert.ok((await page.locator('#deckInspector .di-title').innerText()).length>0);await shot('inspector-icons');await page.locator('#deckInspector .di-close').click();
  });
  await check('detached queue keeps compact named actions on the shared renderer',async()=>{
   const opened=app.waitForEvent('window',{timeout:20000});await page.evaluate(()=>window.__deck25.openPanel('queue'));const panel=await opened;panel.on('pageerror',error=>errors.push(error.message));
   await panel.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});await panel.waitForSelector('#queuePanel .gm-open.dk-compact-action');
   assert.match(await panel.locator('#queuePanel .gm-open').getAttribute('aria-label'),/Categories/);await panel.screenshot({path:path.join(OUT,'detached-queue-icons.png')});await panel.close();
  });
  await check('real transcript retains its primary processing label and compact copy/export actions',async()=>{
   const profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/shelves-chapters/profile-standard'),transcripts=path.resolve('test/output/current/real-transcription');
   if(!fs.existsSync(path.join(profile,'transcripts')))fs.cpSync(transcripts,path.join(profile,'transcripts'),{recursive:true});
   const file=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'));assert.ok(fs.existsSync(file));
   await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),file);await page.waitForSelector('#ltLines .lt-cue');
   assert.equal(await page.locator('#ltStart.dk-compact-action').count(),0);await page.locator('.lt-transcript-actions>summary').click();await page.waitForSelector('#ltCopy.dk-compact-action');await page.locator('#ltCopy').click();assert.match(await page.locator('#ltMessage').innerText(),/copied/i);await shot('transcript-icons');await page.locator('#ltClose').click();
  });
  await check('chapter buttons use four distinct icons in one compact row without losing search or outside interaction',async()=>{
   await page.evaluate(()=>window.__deck25.loadUrlSlot('https://www.youtube.com/watch?v=efU6PNsXG6E',0));await page.evaluate(()=>window.__deck25.chapterBrowserOpen(0));
   await page.waitForFunction(()=>/Whose voters/.test(document.querySelector('.cp-video-title')?.textContent)&&document.querySelector('#chaptersModal [data-preview=ready]'),null,{timeout:60000});
   await page.waitForFunction(()=>document.querySelectorAll('#chaptersModal .actions .dk-compact-action').length>=4);
   const buttons=await page.locator('#chaptersModal .actions button').evaluateAll(nodes=>nodes.filter(b=>b.getClientRects().length).map(b=>({label:b.getAttribute('aria-label'),font:getComputedStyle(b).fontSize,top:Math.round(b.getBoundingClientRect().top),width:b.getBoundingClientRect().width,icon:b.querySelector('.dk-action-icon')?.dataset.actionIcon})));console.log(JSON.stringify(buttons));assert.equal(buttons.length,4);assert.equal(new Set(buttons.map(b=>b.top)).size,1);assert.equal(new Set(buttons.map(b=>b.icon)).size,4);assert.ok(buttons.every(b=>b.font==='0px'&&b.width>=32&&b.width<=33));
   const box=await page.locator('#chaptersModal .cp-modal').boundingBox();assert.equal(box.width,350);assert.equal(box.height,336);
   await page.locator('#chaptersSearch').fill('Crypto');assert.equal(await page.locator('.cp-row').count(),1);await page.locator('#chaptersSearch').fill('');await page.locator('#urlInput').click();assert.equal(await page.locator('#chaptersModal').count(),1);await page.locator('#chaptersSearch').focus();await shot('chapters-icons');
   await page.evaluate(()=>document.documentElement.style.setProperty('--font-scale','1.5'));const enlarged=await page.locator('#chaptersModal .actions').evaluate(el=>{const bounds=el.closest('.cp-modal').getBoundingClientRect();return [...el.querySelectorAll('button')].filter(b=>b.getClientRects().length).every(b=>{const r=b.getBoundingClientRect();return r.width>=48&&r.right<=bounds.right&&r.bottom<=bounds.bottom;});});assert.equal(enlarged,true);await page.evaluate(()=>document.documentElement.style.removeProperty('--font-scale'));
   await page.setViewportSize({width:320,height:600});assert.equal(await page.locator('#chaptersModal .cp-modal').evaluate(b=>b.scrollWidth<=b.clientWidth+1),true);await shot('chapters-icons-narrow');await page.locator('#chaptersClose').click();
  });
  const missing=await page.locator('.dk-compact-action').evaluateAll(nodes=>nodes.filter(b=>!b.getAttribute('aria-label')).map(b=>b.id||b.textContent));assert.deepEqual(missing,[]);
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});await page.waitForSelector('#pasteBtn.dk-compact-action');assert.deepEqual(errors,[]);checks.push('Reload without renderer errors');
 }catch(error){await shot('failure');throw error;}
 finally{fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,'compact-results.json'),JSON.stringify({checks,errors},null,2));await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
