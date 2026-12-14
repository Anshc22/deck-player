'use strict';
// Chromium child frames do not bubble mouse events to the host document.
// Forward only left-button presses, without cancelling the original input.
function install({app,BrowserWindow}){
 const attached=new WeakSet();
 function attach(contents,host,guestId){
  if(!contents||attached.has(contents))return;attached.add(contents);
  contents.on('before-mouse-event',(_event,input)=>{
   if(input.type!=='mouseDown'||input.button!=='left'||host.isDestroyed())return;
   try{host.send('deck-menu-pointer',{x:input.x,y:input.y,guestId,at:Date.now()});}catch(_){}
  });
 }
 function windowCreated(_event,window){const host=window.webContents;attach(host,host);host.on('did-attach-webview',(_event,guest)=>attach(guest,host,guest.id));}
 app.on('browser-window-created',windowCreated);
 for(const window of BrowserWindow.getAllWindows())windowCreated(null,window);
}
module.exports={install};
