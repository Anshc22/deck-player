'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{pathToFileURL}=require('node:url');
const {launch}=require('./lib/audit-app'),{resolveTvFixture}=require('./lib/tv-fixture');
const OUT=path.resolve(process.env.DECK_AUDIT_OUTPUT||'test/output/media-workflows'),profile=path.resolve(process.env.DECK_TEST_PROFILE||'test/output/media-workflows/profile'),mediaDir=path.resolve('test/output/media-workflows/media');
const original=path.join(mediaDir,'Original Spanish speech.wav'),moved=path.join(mediaDir,'Relocated Spanish speech.wav'),url=pathToFileURL(original).href,newUrl=pathToFileURL(moved).href;
const real=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv')),realUrl=pathToFileURL(real).href;
const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const artifacts=()=>['dist/standard-arm64/win-arm64-unpacked/Deck-Standard-arm64.exe','dist/standard-arm64/win-arm64-unpacked/resources/app.asar','dist/arm64/win-arm64-unpacked/Deck-Torrents-arm64.exe','dist/arm64/win-arm64-unpacked/resources/app.asar'].map(file=>({file,size:fs.statSync(file).size,mtime:fs.statSync(file).mtimeMs,sha256:sha(file)}));
(async()=>{
 fs.mkdirSync(OUT,{recursive:true});fs.mkdirSync(mediaDir,{recursive:true});fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'media-relinks.json'),JSON.stringify({links:{},known:{}}));fs.copyFileSync('test/fixtures/translation/spanish.wav',original);assert.ok(fs.existsSync(real),'Real Nocturne fixture is required');
 const transcriptRoot=path.resolve('test/output/current/real-transcription'),jobs=JSON.parse(fs.readFileSync(path.join(transcriptRoot,'jobs.json')));fs.mkdirSync(path.join(profile,'transcripts'),{recursive:true});fs.copyFileSync(path.join(transcriptRoot,'jobs.json'),path.join(profile,'transcripts/jobs.json'));
 for(const job of jobs.jobs){const result=path.join(transcriptRoot,job.id,'result.json');if(fs.existsSync(result)){fs.mkdirSync(path.join(profile,'transcripts',job.id),{recursive:true});fs.copyFileSync(result,path.join(profile,'transcripts',job.id,'result.json'));}}
 const before=artifacts(),checks=[],transcriptHashes=jobs.jobs.filter(job=>fs.existsSync(path.join(profile,'transcripts',job.id,'result.json'))).map(job=>({file:path.join(profile,'transcripts',job.id,'result.json'),hash:sha(path.join(profile,'transcripts',job.id,'result.json'))}));
 const {app,page,errors}=await launch({profile});const check=async(name,run)=>{await run();checks.push(name);console.log('PASS '+name);};
 const shot=async name=>{await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:path.join(OUT,name+'.png')});};
 try{
  await page.setViewportSize({width:1500,height:1000});
  await page.evaluate(()=>{window.DeckStartup.all();window.__deck25.queueClear();localStorage.setItem('deck_queue_autorm','0');});
  await check('real media load and remembered fingerprint',async()=>{
   await page.evaluate(url=>window.__deck25.loadUrlSlot(url,0),url);await page.waitForSelector('.nv-main');await page.waitForFunction(()=>document.querySelector('.nv-main')?.readyState>=1);
   await page.evaluate(()=>document.querySelector('.nv-main').pause());
   await page.waitForFunction(async file=>{const r=await window.deck.mediaRelinks({action:'list',targets:[file]});return r.items[0]?.size>0;},original);
   await page.evaluate(url=>{window.__deck25.queueAdd(url,'Spanish speech');localStorage.setItem('deck_time_notes_v1',JSON.stringify({[window.__deck25.noteKey(url)]:[{t:2,text:'Keep this note',ts:Date.now()}]}));localStorage.setItem('deck_resume_v1',JSON.stringify({[url]:{t:2,dur:8.4,u:url,ts:Date.now()}}));localStorage.setItem('deck_video_markers_v1',JSON.stringify({[window.__deck25.videoMarkerKey(url)]:[{t:2,title:'Saved marker',id:'marker'}]}));window.__deck25.closeSlot(0);},url);
  });
  fs.renameSync(original,moved);
  await check('relink preview, folder scan and apply through the actual controls',async()=>{
   await page.evaluate(()=>window.__deck25.mediaRelinkOpen());await page.waitForSelector('#mediaRelink .mr-row');await shot('relink-preview');
   await app.evaluate(({dialog},mediaDir)=>{dialog.__deckOriginalOpen=dialog.showOpenDialog;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[mediaDir]});},mediaDir);
   await page.getByRole('button',{name:'Scan folder…',exact:true}).click();await page.waitForFunction(()=>/possible matches/.test(document.querySelector('#mediaRelink .fx-status')?.textContent));
   const row=page.locator('#mediaRelink .mr-row').filter({has:page.getByText('Original Spanish speech.wav',{exact:true})});await row.locator('select').selectOption(moved);await row.getByRole('button',{name:'Apply relink',exact:true}).click();await page.waitForFunction(()=>/fingerprint matched/.test(document.querySelector('#mediaRelink .fx-status')?.textContent));await shot('relink-applied');
   await app.evaluate(({dialog})=>{dialog.showOpenDialog=dialog.__deckOriginalOpen;delete dialog.__deckOriginalOpen;});
   const saved=await page.evaluate(({url,newUrl})=>({key:window.DeckMediaIdentity.canonical(newUrl),resume:window.__deck25.resumeFor(newUrl),notes:window.__deck25.noteList(newUrl),markers:window.__deck25.videoMarkersList(window.__deck25.videoMarkerKey(newUrl))}),{url,newUrl});assert.equal(saved.key.toLowerCase(),url.toLowerCase());assert.equal(saved.resume.t,2);assert.equal(saved.notes[0].text,'Keep this note');assert.equal(saved.markers[0].title,'Saved marker');
   await page.locator('#mediaRelink .actions button').click();await page.evaluate(url=>window.__deck25.loadUrlSlot(url,0),url);await page.waitForFunction(()=>document.querySelector('.nv-main')?.readyState>=1);await page.evaluate(()=>{document.querySelector('.nv-main').pause();window.__deck25.closeSlot(0);});
  });
  await check('seek undo and redo cover chapters, native keyboard timeline, pointer scrubs and independent slots',async()=>{
   await page.evaluate(url=>window.__deck25.loadUrlSlot(url,0),realUrl);await page.waitForFunction(()=>document.querySelector('.nv-main')?.readyState>=1);await page.evaluate(()=>{document.querySelector('.nv-main').pause();window.__deck25.userSeek(0,30,{history:false});});
   await page.waitForFunction(()=>Math.abs(document.querySelector('.nv-main').currentTime-30)<.5);await page.evaluate(()=>window.__deck25.userSeek(0,90,{label:'Chapter / timestamp'}));await page.waitForFunction(()=>Math.abs(document.querySelector('.nv-main').currentTime-90)<.5);
   await page.evaluate(()=>window.__deck25.seekUndo(0));await page.waitForFunction(()=>Math.abs(document.querySelector('.nv-main').currentTime-30)<.5);await page.evaluate(()=>window.__deck25.seekRedo(0));await page.waitForFunction(()=>Math.abs(document.querySelector('.nv-main').currentTime-90)<.5);
   await page.locator('.nv-progress').first().focus();await page.keyboard.press('ArrowRight');await page.waitForFunction(()=>window.__deck25.seekTrail(0).entries.at(-1)?.label==='Timeline keyboard');const before=await page.evaluate(()=>window.__deck25.seekTrail(0).entries.at(-1).from);await page.evaluate(()=>window.__deck25.seekUndo(0));await page.waitForFunction(t=>Math.abs(document.querySelector('.nv-main').currentTime-t)<.5,before);
   const track=await page.locator('.nv-progress .nv-track').first().boundingBox();await page.mouse.move(track.x+track.width*.1,track.y+3);await page.mouse.down();await page.mouse.move(track.x+track.width*.2,track.y+3,{steps:4});await page.mouse.up();await page.waitForFunction(()=>window.__deck25.seekTrail(0).entries.at(-1)?.label==='Seek bar');
   await page.evaluate(()=>window.__deck25.playbackTools(0,'seek'));await page.locator('[data-pt=history] summary').click();await shot('seek-history');assert.ok(await page.locator('[data-pt=history] li').count()>=2);await page.evaluate(()=>window.__deck25.playbackToolsClose());
   await page.evaluate(url=>window.__deck25.loadUrlSlot(url,1),url);await page.waitForFunction(()=>window.__deck25.plInfo(1)?.t>=0);assert.equal(await page.evaluate(()=>window.__deck25.seekTrail(1).entries.length),0);await page.evaluate(()=>window.__deck25.closeSlot(1));
  });
  await check('queue finish labels retain unknown durations and do not invent an end time while paused',async()=>{
   await page.waitForFunction(()=>document.querySelector('.fx-queue-estimate')?.textContent.includes('At most unknown'));const text=await page.locator('.fx-queue-estimate').innerText();assert.ok(!text.includes('estimated finish'));assert.ok(text.includes('At least'));assert.match(await page.locator('.fx-queue-estimate').getAttribute('title'),/From current/);await shot('queue-estimates');
  });
  await check('quality review uses the completed real transcript, filters issues and seeks to original media',async()=>{
   await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),real);await page.waitForSelector('#ltLines .lt-cue');await page.locator('#ltQualityReview').click();await page.waitForSelector('#ltLines .lt-quality-cue');assert.match(await page.locator('#ltReviewSummary').innerText(),/may be silence/);await shot('transcript-quality');
   const first=page.locator('#ltLines .lt-quality-cue').first(),time=Number(await first.getAttribute('data-lt-cue'));await first.click();await page.waitForFunction(t=>Math.abs(document.querySelector('.nv-main').currentTime-t)<1,time);await page.locator('#ltSearch').fill('No transcript');assert.ok((await page.locator('#ltLines .lt-quality-cue').count())>0);await page.locator('#ltSearch').fill('');
   await page.setViewportSize({width:600,height:850});assert.equal(await page.locator('#ltModal .modal').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);await page.locator('#ltQualityReview').scrollIntoViewIfNeeded();await shot('transcript-quality-narrow');await page.setViewportSize({width:1500,height:1000});await page.locator('#ltClose').click();
   for(const item of transcriptHashes)assert.equal(sha(item.file),item.hash,'Review must not rewrite original transcripts');
  });
  await check('reload retains queue items, relinks and original saved identities without renderer errors',async()=>{
   const queueCount=await page.evaluate(()=>window.__deck25.queueUrls().length);await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);await page.evaluate(()=>window.DeckMediaIdentity.ready);assert.ok(await page.evaluate(count=>window.__deck25.queueUrls().length>=count,queueCount));assert.equal((await page.evaluate(url=>window.DeckMediaIdentity.canonical(url),newUrl)).toLowerCase(),url.toLowerCase());assert.deepEqual(errors,[]);
  });
 }catch(error){await shot('failure');throw error;}
 finally{await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();const after=artifacts();fs.writeFileSync(path.join(OUT,'verification.json'),JSON.stringify({at:new Date().toISOString(),checks,errors,artifactsUnchanged:JSON.stringify(before)===JSON.stringify(after),before,after},null,2));assert.deepEqual(after,before,'Packaged apps must remain byte-identical');}
})().catch(error=>{console.error(error);process.exitCode=1;});
