'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {translateSegments}=require('../../main-modules/transcription-translation');
const cues=[{t:13,d:2,text:'Hola, buenos días.',words:[{t:13,d:1,text:'Hola'}],wordTiming:'engine'},{t:16,d:3,text:'Gracias por venir.'}];
test('online translation preserves cue times and accepts reordered IDs without stale word timings',async()=>{
  const result=await translateSegments(cues,{},undefined,{request:async()=>JSON.stringify({lines:[{id:1,text:'Thank you for coming.'},{id:0,text:'Hello, good morning.'}]})});
  assert.deepEqual(result.map(c=>[c.t,c.d]),[[13,2],[16,3]]);assert.equal(result[0].text,'Hello, good morning.');assert.equal(result[0].words,undefined);assert.equal(cues[0].text,'Hola, buenos días.');
});
test('missing, duplicated or unknown translated cues fail without discarding recognized speech',async()=>{
  for(const lines of [[{id:0,text:'Hello'}],[{id:0,text:'Hello'},{id:0,text:'Thanks'}],[{id:0,text:'Hello'},{id:2,text:'Thanks'}],[{id:0,text:''},{id:1,text:'Thanks'}]])await assert.rejects(translateSegments(cues,{},undefined,{request:async()=>JSON.stringify({lines})}),/line|cue/i);
});
test('silent sections never call an online model',async()=>{assert.deepEqual(await translateSegments([],{},undefined,{request:()=>{throw Error('must not send');}}),[]);});
test('translation cancellation is honored before sending text',async()=>{const controller=new AbortController();controller.abort(Error('Stopped'));await assert.rejects(translateSegments(cues,{},controller.signal,{request:()=>{throw Error('must not send');}}),/Stopped/);});

const engine=require('../../main-modules/transcription-engine');
test('audio tags distinguish metadata input from output audio and known unreliable models',()=>{
  assert.equal(engine.modelAudioStatus({modalities:{input:['text','audio'],output:['text']}},'test'),'audio');
  assert.equal(engine.modelAudioStatus({modalities:{input:['text'],output:['audio']}},'tts'),'unsupported');
  assert.equal(engine.modelAudioStatus(undefined,'new-model'),'unknown');
  assert.equal(engine.modelAudioStatus({modalities:{input:['audio']}},'muse-spark-1.3-contributor'),'unreliable');
});
test('translation requests use text only through Chat and Responses; direct audio still carries audio',async()=>{
  const original=global.fetch,requests=[];
  global.fetch=async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});const text='{"language":"es","segments":[{"start":0,"end":1,"text":"Hello."}]}';return new Response(JSON.stringify(url.endsWith('/responses')?{output_text:text}:{choices:[{message:{content:text}}]}));};
  try{for(const format of ['chat','responses']){const config={base:'https://provider.example/v1',model:'example',format};await engine.cloudText('Translate Spanish into English.',config);const request=requests.at(-1),content=format==='chat'?request.body.messages[0].content:request.body.input[0].content;assert.equal(content.length,1);assert.ok(!JSON.stringify(request.body).includes('input_audio'));await engine.cloudAudio(require('node:path').resolve('test/fixtures/translation/spanish.wav'),config,8.4,'auto',undefined,{translate:true});assert.match(JSON.stringify(requests.at(-1).body),/input_audio/);assert.match(JSON.stringify(requests.at(-1).body),/Translate all spoken languages/);}}
  finally{global.fetch=original;}
});
test('translation batches long sections without changing ID order or timestamps',async()=>{
  const source=Array.from({length:125},(_,i)=>({t:i*2,d:1,text:'Hola '+i}));let calls=0;
  const result=await translateSegments(source,{},undefined,{request:async prompt=>{calls++;const {lines}=JSON.parse(prompt.slice(prompt.indexOf('\n')+1));return JSON.stringify({lines:lines.map(c=>({id:c.id,text:'Hello '+c.id}))});}});
  assert.equal(calls,3);assert.deepEqual(result.map(c=>c.t),source.map(c=>c.t));assert.equal(result[124].text,'Hello 124');
});
test('native Anthropic text translation uses Messages and extracts text',async()=>{
  const original=global.fetch;global.fetch=async(url,options)=>{assert.equal(url,'https://api.anthropic.com/v1/messages');assert.equal(options.headers['x-api-key'],'test-key');assert.equal(options.headers.Authorization,undefined);assert.equal(JSON.parse(options.body).reasoning_effort,undefined);return new Response(JSON.stringify({content:[{type:'text',text:'English translation'}]}));};
  try{assert.equal(await engine.cloudText('Translate.',{base:'https://api.anthropic.com/v1',model:'test',key:'test-key',reason:'high'}),'English translation');}finally{global.fetch=original;}
});
