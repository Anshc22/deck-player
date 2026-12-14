'use strict';
require('./silent-electron');
const fs=require('node:fs'),path=require('node:path'),{_electron}=require('playwright-core');
const ROOT=path.resolve(__dirname,'../../..'),OUT=path.resolve(ROOT,process.env.DECK_AUDIT_OUTPUT||'test/output/current');
async function launch({edition=process.env.DECK_EDITION||'standard',profile=path.join(OUT,'profile-'+edition)}={}){
  fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(path.join(profile,'deck-settings.json'),JSON.stringify({autoResume:false,restoreLayout:false,restApi:false,notifySystem:false,notifyLive:false}));
  const app=await _electron.launch({executablePath:process.env.DECK_EXE?path.resolve(process.env.DECK_EXE):require('electron'),cwd:ROOT,args:['--user-data-dir='+profile,...(process.env.DECK_EXE?[]:[ROOT])],env:{...process.env,DECK_EDITION:edition,DECK_SKIP_UPDATE:'1'},timeout:60000});
  try {if(process.env.DECK_EXE){const runtime=await app.evaluate(({app})=>({packaged:app.isPackaged,arch:process.arch,exe:process.execPath,silent:app.commandLine.hasSwitch('mute-audio')}));if(!runtime.packaged||runtime.arch!=='arm64'||!runtime.silent||runtime.exe.toLowerCase()!==path.resolve(process.env.DECK_EXE).toLowerCase())throw Error('Wrong packaged QA target: '+JSON.stringify(runtime));fs.mkdirSync(OUT,{recursive:true});fs.writeFileSync(path.join(OUT,'runtime.json'),JSON.stringify(runtime,null,2));}
    const page=await app.firstWindow();await page.waitForFunction(()=>window.__deckReady===true,null,{timeout:60000});const errors=[];page.on('pageerror',error=>{if(!/youtube\.com\/s\/_\/ytembeds|isExternalMethodAvailable/.test(error.stack||''))errors.push(error.stack||error.message);});return {app,page,errors,profile};}
  catch(error){await app.close();throw error;}
}
module.exports={launch,ROOT,OUT};
