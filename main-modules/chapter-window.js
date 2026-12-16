'use strict';
const fs=require('node:fs'),path=require('node:path');
function register({app,BrowserWindow,ipcMain,clipboard},context){
  let win=null,snapshot=null,saveTimer=null,reason='close';
  const savedPath=()=>path.join(app.getPath('userData'),'deck-chapter-window.json');
  const owner=()=>{const w=context.getWin();if(!w||w.isDestroyed())return null;try{const wc=w.webContents;return wc&&!wc.isDestroyed()?wc:null;}catch(_){return null;}};
  const send=(channel,value)=>{const target=owner();if(target&&!target.isDestroyed())target.send(channel,value);};
  const save=()=>{clearTimeout(saveTimer);if(win&&!win.isDestroyed())try{fs.writeFileSync(savedPath(),JSON.stringify(win.getNormalBounds()));}catch(_){}};
  const status=()=>({ok:true,open:!!win&&!win.isDestroyed(),id:win&&!win.isDestroyed()?win.id:null,bounds:win&&!win.isDestroyed()?win.getBounds():null});
  function close(why='close'){if(win&&!win.isDestroyed()){reason=why;win.close();}return {ok:true};}
  function open(rect){
    if(win&&!win.isDestroyed()){win.show();win.focus();send('chapter-window-request');return status();}
    let bounds;try{bounds=JSON.parse(fs.readFileSync(savedPath(),'utf8'));}catch(_){}
    const parent=context.getWin();if(!bounds&&parent&&!parent.isDestroyed()){const content=parent.getContentBounds(),zoom=parent.webContents.getZoomFactor();bounds={x:Math.round(content.x+(Number(rect?.x)||30)*zoom),y:Math.round(content.y+(Number(rect?.y)||50)*zoom),width:350,height:336};}
    bounds=context.places.fit(bounds?{b:bounds}:null)||{width:350,height:336};
    reason='close';win=new BrowserWindow({...bounds,minWidth:280,minHeight:250,title:'Deck — Chapters',icon:context.getIcon?.(),frame:false,autoHideMenuBar:true,backgroundColor:'#1a1f26',show:false,webPreferences:{preload:path.join(__dirname,'chapter-window-preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    const current=win;context.places.track('panel:chapters',current,{kind:'panel',payload:{panel:'chapters'}});
    current.webContents.setWindowOpenHandler(()=>({action:'deny'}));current.webContents.on('will-navigate',event=>event.preventDefault());
    current.once('ready-to-show',()=>{if(!current.isDestroyed()){current.show();send('chapter-window-request');}});
    for(const event of ['move','resize'])current.on(event,()=>{clearTimeout(saveTimer);saveTimer=setTimeout(save,200);});
    current.on('close',save);current.on('closed',()=>{clearTimeout(saveTimer);if(win===current){win=null;send('chapter-window-closed',{reason});}});
    current.loadURL(context.origin+'/chapters-window.html?deckwindow=panel&panel=chapters');return status();
  }
  const mainEvent=event=>{const target=owner();return !!target&&event.sender===target;};
  const childEvent=event=>win&&!win.isDestroyed()&&event.sender===win.webContents;
  ipcMain.handle('chapter-window-open',(event,rect)=>mainEvent(event)?open(rect):{ok:false,error:'Only the player window can open chapters.'});
  ipcMain.handle('chapter-window-status',event=>mainEvent(event)?status():{ok:false});
  ipcMain.handle('chapter-window-state',event=>childEvent(event)?snapshot:null);
  ipcMain.handle('chapter-window-copy',(event,token)=>{if(!childEvent(event)||token!==snapshot?.token)return {ok:false};clipboard.writeText(String(snapshot.copyText||''));return {ok:true};});
  ipcMain.on('chapter-window-publish',(event,value)=>{if(!mainEvent(event)||!value||typeof value.token!=='string'||JSON.stringify(value).length>4000000)return;snapshot=value;if(win&&!win.isDestroyed())win.webContents.send('chapter-window-update',snapshot);});
  ipcMain.handle('chapter-window-close',(event,why)=>mainEvent(event)||childEvent(event)?close(why==='dock'?'dock':'close'):{ok:false});
  ipcMain.on('chapter-window-action',(event,action)=>{if(childEvent(event)&&action&&action.token===snapshot?.token&&['seek','search','scroll','current','previews','chapters','copy'].includes(action.action))send('chapter-window-action',action);});
  app.once('before-quit',()=>{save();close();});
  return {open,close,closeAll:()=>close('close'),status};
}
module.exports={register};
