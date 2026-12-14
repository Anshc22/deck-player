'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {TranscriptionService}=require('../../main-modules/transcription'),{resolveTvFixture}=require('./lib/tv-fixture');
(async()=>{
  const root=path.resolve('test/output/current/real-transcription'),toolsDir=path.join(process.env.LOCALAPPDATA,'Deck','speech-tools');
  const service=new TranscriptionService({root,toolsDir});
  try{
    const file=resolveTvFixture(path.join(process.env.USERPROFILE,'Downloads','SampleShow.S01E01.mkv'));
    const info=await service.inspect(file);assert.ok(info.duration>110&&info.audio.length>0);
    service.on('change',({job})=>console.log(job.phase));
    const from=process.env.DECK_QA_FULL_TRANSCRIPTION==='1'?0:90,to=process.env.DECK_QA_FULL_TRANSCRIPTION==='1'?info.duration:110;
    const {job}=await service.start({target:file,engine:'offline',language:'auto',translate:true,from,to});
    await service.idle();const result=await service.read(job.id);assert.equal(result.job.state,'complete',result.job.error);assert.equal(result.job.outputLanguage,'en');assert.equal(result.language,'en');
    for(const cue of result.segments){assert.ok(cue.t>=from&&cue.t+cue.d<=to+.01&&cue.d>0);}
    const report={file,from,to,state:result.job.state,outputLanguage:result.language,sourceLanguage:result.sourceLanguage,cues:result.segments.length,cliTranslation:result.job.translate};
    fs.writeFileSync(path.resolve('test/output/current/real-transcription.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }finally{await service.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
