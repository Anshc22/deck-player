'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('chapterWindow',{
  state:()=>ipcRenderer.invoke('chapter-window-state'),
  copy:token=>ipcRenderer.invoke('chapter-window-copy',token),
  action:value=>ipcRenderer.send('chapter-window-action',value),
  close:reason=>ipcRenderer.invoke('chapter-window-close',reason),
  onUpdate:callback=>{ipcRenderer.on('chapter-window-update',(_event,state)=>callback(state));}
});
