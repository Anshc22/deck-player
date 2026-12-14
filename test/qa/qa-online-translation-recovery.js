'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),fsp=fs.promises,path=require('node:path');
const engine=require('../../main-modules/transcription-engine'),{TranscriptionService}=require('../../main-modules/transcription');
(async()=>{
  const parent=path.resolve('test/output/current/online-translation');await fsp.mkdir(parent,{recursive:true});const root=await fsp.mkdtemp(path.join(parent,'recovery-'));
  const original=engine.run;let recognitionRuns=0,fail=true;
  engine.run=(command,...args)=>{if(/whisper-cli/i.test(command))recognitionRuns++;return original(command,...args);};
  const options={root,toolsDir:path.join(process.env.LOCALAPPDATA,'Deck','speech-tools'),translator:async(cues)=>{if(fail)throw Error('Simulated provider outage');return cues.map(({words,wordTiming,...c})=>({...c,text:'English '+c.text}));}};let service=new TranscriptionService(options);
  const config={base:'https://provider.example/v1',model:'muse-spark-1.3-contributor',format:'responses',key:'test-secret-never-persist'};
  try{
    const {job}=await service.start({target:path.resolve('test/fixtures/translation/spanish.wav'),engine:'hybrid',translate:false,language:'auto'},config);await service.idle();
    let result=await service.read(job.id);assert.equal(result.job.state,'failed');assert.match(result.job.error,/provider outage/);assert.equal(result.job.translate,true);
    const speechFile=path.join(root,job.id,'speech-0.json'),speech=JSON.parse(await fsp.readFile(speechFile,'utf8'));assert.ok(speech.segments.length>0);assert.equal(speech.language,'es');assert.equal(recognitionRuns,1);
    assert.ok(!(await fsp.readFile(path.join(root,'jobs.json'),'utf8')).includes(config.key));
    await service.close();service=new TranscriptionService(options);await service.ready;
    await assert.rejects(service.resume(job.id,{...config,model:'different'}),/Select that model/);
    fail=false;await service.resume(job.id,config);await service.idle();result=await service.read(job.id);assert.equal(result.job.state,'complete',result.job.error);assert.equal(recognitionRuns,1,'Resume must reuse saved recognition');assert.equal(result.language,'en');assert.equal(result.sourceLanguage,'es');assert.deepEqual(result.segments.map(c=>[c.t,c.d]),speech.segments.map(c=>[c.t,c.d]));
    const cached=await service.start({target:job.file,engine:'hybrid',language:'auto'},config);assert.equal(cached.cached,true);
    const report={recognitionRuns,failedTranslationSaved:true,resumeReusedSpeech:true,restartPassed:true,credentialsNotPersisted:true,sourceLanguage:result.sourceLanguage,outputLanguage:result.language,cues:result.segments.length,cached:true};await fsp.writeFile(path.join(parent,'recovery-result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await service.close();engine.run=original;if(path.dirname(root)===parent)await fsp.rm(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
