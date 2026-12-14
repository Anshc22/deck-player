'use strict';
// Source-only audit. Does not build, replace or launch release executables.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const ROOT=path.resolve(__dirname,'..'),OUT=path.resolve(ROOT,process.env.DECK_AUDIT_OUTPUT||'test/output/audit-'+new Date().toISOString().replace(/[:.]/g,'-'));process.env.DECK_AUDIT_OUTPUT=OUT;
fs.mkdirSync(OUT,{recursive:true});
const suites=[
  ['core',['--test',...fs.readdirSync(path.join(ROOT,'test/qa')).filter(name=>name.endsWith('-core.js')).sort().map(name=>'test/qa/'+name)]],
  ['state-machines',['test/qa/qa-state-machines-ui.js']],
  ['catalog-9',['test/qa/qa-catalog-9-ui.js']],
  ['layout-surfaces',['test/qa/qa-layout-surfaces-ui.js']],
  ['layout-torrents',['test/qa/qa-layout-torrents-ui.js']]
];
function run(name,args){return new Promise(resolve=>{
  const start=Date.now(),log=fs.createWriteStream(path.join(OUT,name+'.log'));
  const env={...process.env,...(['deep','state','short'].includes(name)?{DECK_AUDIT_OUTPUT:path.join(OUT,name)}:{}),...(name==='short'?{DECK_AUDIT_LAYOUT:'short'}:{})};
  const child=cp.spawn(process.execPath,['--require',path.join(ROOT,'test/qa/lib/silent-electron.js'),...args],{cwd:ROOT,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let output='',timedOut=false;
  for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{log.write(data);output+=data;});
  const timer=setTimeout(()=>{
    timedOut=true;
    if(process.platform==='win32')cp.spawnSync('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
    else child.kill('SIGKILL');
  },180000);
  child.on('error',error=>{output+='\n'+error.message;});
  child.on('close',code=>{clearTimeout(timer);log.end();const ok=code===0&&!timedOut;
    console.log((ok?'PASS ':'FAIL ')+name+' ('+((Date.now()-start)/1000).toFixed(1)+'s)');
    if(!ok)console.log(output.split('\n').slice(-18).join('\n'));
    resolve({name,ok,code,timedOut,ms:Date.now()-start});
  });
});}
(async()=>{
  cp.execFileSync(process.execPath,['scripts/build-renderer.js'],{cwd:ROOT,stdio:'inherit',windowsHide:true});
  const files=['main.js','preload.js','preload-torrents.js','preload-website.js'];
  for(const dir of ['main-modules','renderer/shared','renderer/torrent','renderer/worklets'])for(const name of fs.readdirSync(path.join(ROOT,dir)))if(name.endsWith('.js'))files.push(dir+'/'+name);
  for(const file of files)require('esbuild').transformSync(fs.readFileSync(path.join(ROOT,file),'utf8'),{loader:'js',sourcefile:file,logLevel:'silent'});
  console.log('PASS syntax ('+files.length+' main, preload, shared, torrent and worklet files; renderer parts checked by build)');
  const results=[];
  for(const [name,args]of suites)results.push(await run(name,args));
  cp.execFileSync(process.execPath,['scripts/build-renderer.js','--check'],{cwd:ROOT,stdio:'inherit',windowsHide:true});
  fs.writeFileSync(path.join(OUT,'summary.json'),JSON.stringify({at:new Date().toISOString(),syntaxFiles:files.length,results},null,2));
  if(results.some(x=>!x.ok))process.exitCode=1;
})().catch(error=>{console.error(error);process.exitCode=1;});
