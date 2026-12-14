'use strict';
require('./lib/silent-electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {launch}=require('./lib/audit-app');
const OUT=path.resolve('test/output/current/online-translation');
const EDITION=process.env.DECK_EDITION||'standard',artifact=name=>path.join(OUT,EDITION+'-'+name);
(async()=>{
  const profile=path.join(OUT,'profile-'+EDITION);fs.mkdirSync(profile,{recursive:true});
  if(!fs.existsSync(path.join(profile,'Local Storage')))fs.cpSync(path.join(process.env.APPDATA,'Deck','Local Storage'),path.join(profile,'Local Storage'),{recursive:true,filter:p=>path.basename(p)!=='LOCK'});
  const {app,page,errors}=await launch({profile});
  try{
    await page.setViewportSize({width:1400,height:950});
    const file=path.resolve('test/fixtures/translation/spanish.wav');
    await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),file);
    await page.locator('#ltEngine').selectOption('hybrid');await page.locator('#ltOptions>summary').click();await page.locator('#ltLanguage').fill('auto');await page.locator('#ltAutoChap').uncheck();
    await page.waitForFunction(()=>/Only subtitle text/.test(document.querySelector('#ltCapability')?.textContent||''));
    assert.equal(await page.locator('#ltTranslate').isChecked(),true);assert.equal(await page.locator('#ltTranslate').isDisabled(),true);
    const before=await page.evaluate(async()=>{const r=await window.deck.transcription({action:'list'});return Object.fromEntries(r.jobs.map(j=>[j.id,j.updatedAt]));});
    await page.locator('#ltStart').click();
    let terminal;const deadline=Date.now()+240000;
    while(Date.now()<deadline){const jobs=await page.evaluate(async()=>{const r=await window.deck.transcription({action:'list'});return r.jobs;});terminal=jobs.find(j=>j.file===file&&j.engine==='hybrid'&&(!before[j.id]||j.updatedAt>before[j.id])&&['complete','failed'].includes(j.state));if(terminal)break;await page.waitForTimeout(500);}
    assert.ok(terminal,'The online translation did not finish within four minutes');assert.equal(terminal.state,'complete',terminal.error);
    await page.waitForFunction(()=>/Transcript ready|Needs attention|Could not save|No speech detected/.test(document.querySelector('#ltStatus')?.textContent||''),null,{timeout:10000});
    const status=await page.locator('#ltStatus').innerText();await page.locator('#ltOptions>summary').click();await page.mouse.move(3,3);await page.evaluate(()=>document.dispatchEvent(new Event('deck-hide-tooltip')));await page.screenshot({path:artifact('online-translation.png')});
    assert.match(status,/Transcript ready/);
    const result=await page.evaluate(async file=>{const list=await window.deck.transcription({action:'list'});const job=list.jobs.filter(j=>j.file===file&&j.engine==='hybrid').sort((a,b)=>b.createdAt-a.createdAt)[0];return window.deck.transcription({action:'read',id:job.id});},file);
    assert.equal(result.language,'en');assert.equal(result.sourceLanguage,'es');assert.equal(result.job.translate,true);assert.ok(result.segments.length>0);
    const text=result.segments.map(c=>c.text).join(' ');assert.match(text,/Aristarch|Aristar|solar system/i);assert.match(text,/sun/i);assert.doesNotMatch(text,/milenios|giraba|en torno/i);
    for(const cue of result.segments)assert.ok(cue.t>=0&&cue.d>0&&cue.t+cue.d<=result.job.duration+.01);
    // Provider catalog tags are visible in both model pickers; no selection changes.
    await page.locator('#ltOptions>summary').click();await page.locator('#ltModelMode').selectOption('separate');await page.locator('#ltModelsLoad').click();
    await page.waitForFunction(()=>document.querySelectorAll('#ltModels option').length>0,null,{timeout:45000});
    const labels=await page.locator('#ltModels option').evaluateAll(options=>options.map(o=>({id:o.value,label:o.label})));
    assert.ok(labels.every(o=>/Audio input|No audio input listed|Not for audio transcription|Audio support unknown/.test(o.label)));
    assert.ok(labels.some(o=>/muse-spark-1\.3/.test(o.id)&&o.label==='Not for audio transcription'));
    const audioModel=labels.find(o=>o.label==='Audio input');assert.ok(audioModel,'Expected at least one cataloged audio-input model');
    await page.locator('#ltModel').fill(audioModel.id);await page.waitForFunction(()=>document.querySelector('#ltModelAudioTag')?.textContent==='Audio input');
    await page.screenshot({path:artifact('audio-model-tag.png')});
    await page.locator('#ltModel').fill(result.job.model);await page.waitForFunction(()=>document.querySelector('#ltModelAudioTag')?.textContent==='Not for audio transcription');
    // Offline preference is restored on leaving the mandatory translation mode.
    await page.locator('#ltEngine').selectOption('offline');await page.locator('#ltTranslate').uncheck();await page.locator('#ltEngine').selectOption('hybrid');assert.equal(await page.locator('#ltTranslate').isChecked(),true);await page.locator('#ltEngine').selectOption('offline');assert.equal(await page.locator('#ltTranslate').isChecked(),false);
    await page.locator('#ltClose').click();await page.locator('#moreBtn').click();await page.locator('#settingsBtn').click();
    await page.waitForSelector('#settingsModal.open');await page.evaluate(()=>window.__deck25.aiModelsRefresh());await page.waitForFunction(()=>[...document.querySelectorAll('#aiModel option')].some(o=>o.textContent.includes('Audio input'))&&!document.querySelector('#aiModelsRefresh').disabled,null,{timeout:45000});
    const settingsLabels=await page.locator('#aiModel option').allTextContents();assert.ok(settingsLabels.some(label=>/Audio input/.test(label)));assert.ok(settingsLabels.some(label=>/Not for audio transcription/.test(label)));
    await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.__deckReady===true);
    await page.evaluate(file=>window.__deck25.localTranscriptOpen(file,0),file);await page.locator('#ltEngine').selectOption('hybrid');
    await page.waitForFunction(()=>/Transcript ready/.test(document.querySelector('#ltStatus')?.textContent||''));
    assert.equal(await page.locator('#ltStart').isDisabled(),false);assert.deepEqual(errors,[]);
    const report={at:new Date().toISOString(),edition:EDITION,model:result.job.model,provider:result.job.provider,sourceLanguage:result.sourceLanguage,outputLanguage:result.language,text,cues:result.segments.length,labels,settingsLabels,reloadPassed:true,errors};
    fs.writeFileSync(artifact('live-result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({edition:EDITION,text,cues:result.segments.length,model:result.job.model,labeledModels:labels.length,settingsLabels:settingsLabels.length,reloadPassed:true,errors}));
  }catch(error){await page.screenshot({path:artifact('failure.png')});console.error('Status: '+await page.locator('#ltStatus').innerText().catch(()=>''));throw error;}finally{await app.evaluate(({app})=>{app.isQuitting=true;}).catch(()=>{});await app.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
