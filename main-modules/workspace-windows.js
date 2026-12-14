'use strict';
const path=require('node:path'),crypto=require('node:crypto');
let activeWindows=null;
function closeAll(){
  if(!activeWindows)return;
  for(const r of [...activeWindows.values()]){try{if(r&&r.win&&!r.win.isDestroyed())r.win.close();}catch(_){}}
}
function register({app,ipcMain,BrowserWindow,screen,places,origin,isUIURL,getMain}) {
  const windows=new Map(),reports=new Map();
  activeWindows=windows;
  const trusted=e=>e.senderFrame===e.sender.mainFrame&&isUIURL(e.senderFrame.url);
  ipcMain.handle('workspace-window',async(e,p={})=>{try{
    if(!trusted(e))throw Error('Deck window required.');
    const caller=BrowserWindow.fromWebContents(e.sender);
    if(p.action==='report'){if(!reports.has(e.sender.id))e.sender.once('destroyed',()=>reports.delete(e.sender.id));reports.set(e.sender.id,{workspace:String(p.name||'Current').slice(0,100),content:String(p.content||'').slice(0,600)});return {ok:true};}
    if(p.action==='list')return {ok:true,windows:BrowserWindow.getAllWindows().filter(w=>!w.isDestroyed()&&isUIURL(w.webContents.getURL())).map(w=>({id:w.id,key:[...windows].find(([,r])=>r.win===w)?.[0],title:w.getTitle(),display:screen.getDisplayMatching(w.getBounds()).id,...reports.get(w.webContents.id)}))};
    if(p.action==='state'){const r=windows.get(String(p.key));if(!r||r.win!==caller)throw Error('Workspace not found.');return {ok:true,snapshot:r.snapshot};}
    if(p.action==='capture'){const r=windows.get(String(p.key));if(!r||r.win.isDestroyed())throw Error('Workspace window is closed.');return {ok:true,snapshot:await r.win.webContents.executeJavaScript('window.__deck25.workspaceSnapshot()')};}
    if(p.action==='return'){
      const r=windows.get(String(p.key)),main=getMain();if(!r||r.win.isDestroyed()||!main||main.isDestroyed())throw Error('Workspace or main window is unavailable.');
      const snapshot=await r.win.webContents.executeJavaScript('window.__deck25.workspaceSnapshot()');
      const restored=await main.webContents.executeJavaScript('window.__deck25.workspaceSwitch('+JSON.stringify(snapshot)+')');
      if(!restored)throw Error('The main window could not restore this workspace.');r.win.close();main.show();main.focus();return {ok:true};
    }
    if(p.action==='return-panel'){
      if(!['queue','library','related','history','playlists','vod','transcript','airecap','mem','xfeed','chapters','playqueue','aiusage'].includes(p.panel))throw Error('This panel cannot be returned through this action.');const main=getMain();if(!main||main.isDestroyed())throw Error('Main window is unavailable.');
      await main.webContents.executeJavaScript('window.__deck25.workspacePanelReturn('+JSON.stringify(p.panel)+','+JSON.stringify(p.payload||{})+')');main.show();main.focus();return {ok:true};
    }
    if(p.action==='close'){const r=windows.get(String(p.key));if(r&&r.win&&!r.win.isDestroyed())r.win.close();return {ok:true};}
    if(p.action==='open'){
      const snapshot=p.snapshot;if(!snapshot||!Array.isArray(snapshot.slots)||snapshot.slots.length>16)throw Error('Invalid workspace snapshot.');
      const key=crypto.randomUUID(),win=new BrowserWindow({width:1100,height:760,show:false,title:'Deck · '+String(snapshot.name||'Workspace').slice(0,80),webPreferences:{preload:path.join(__dirname,'..','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,webviewTag:true,backgroundThrottling:false}});
      const contentsId=win.webContents.id;windows.set(key,{win,snapshot});places.track('workspace:'+key,win,{kind:'workspace',payload:{workspace:snapshot.name}});win.once('ready-to-show',()=>win.show());win.on('closed',()=>{windows.delete(key);reports.delete(contentsId);});win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',(event,url)=>{if(!isUIURL(url))event.preventDefault();});await win.loadURL(origin+'/?workspace='+key);return {ok:true,key};
    }
    throw Error('Unknown workspace action.');
  }catch(error){return {ok:false,error:error.message};}});
  ipcMain.handle('display-color-status',e=>{try{if(!trusted(e))return {ok:false};const win=BrowserWindow.fromWebContents(e.sender);if(!win||win.isDestroyed())return {ok:false};const d=screen.getDisplayMatching(win.getBounds());return {ok:true,id:d.id,label:d.label||'Display '+d.id,colorSpace:d.colorSpace||null,colorDepth:d.colorDepth||null,depthPerComponent:d.depthPerComponent||null,forcedProfile:app.commandLine.getSwitchValue('force-color-profile')||null,management:'Chromium display color management',hdrOutput:'unavailable',iccPath:'unavailable'};}catch(_){return {ok:false};}});
  app.on('before-quit',()=>closeAll());
  return {closeAll,close:closeAll};
}
module.exports={register,closeAll};
