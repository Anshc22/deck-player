'use strict';
const fs=require('node:fs'),path=require('node:path');
function decode(value){
 if(typeof value!=='string'||value.length>24*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))throw Error('Invalid chart image');
 const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64');
 if(bytes.length<33||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')throw Error('Invalid PNG image');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(!width||!height||width>8192||height>8192||width*height>16777216)throw Error('Chart image is too large');
 return bytes;
}
function register({ipcMain,app,BrowserWindow,dialog,isUIURL}){
 ipcMain.handle('save-chart-image',async(event,p)=>{try{
  if(!isUIURL(event.senderFrame?.url)||event.senderFrame!==event.sender.mainFrame)return {ok:false,error:'Deck window required'};
  const bytes=decode(p?.dataURL),kind=String(p?.name||'chart').replace(/[^a-z0-9-]/gi,'').slice(0,60)||'chart';
  const r=await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender),{title:'Export chart image',defaultPath:path.join(app.getPath('downloads'),'deck-'+kind+'-'+new Date().toISOString().slice(0,10)+'.png'),filters:[{name:'PNG image',extensions:['png']}],properties:['createDirectory','showOverwriteConfirmation']});
  if(r.canceled||!r.filePath)return {ok:false,cancelled:true};const file=/\.png$/i.test(r.filePath)?r.filePath:r.filePath+'.png';await fs.promises.writeFile(file,bytes);return {ok:true,file};
 }catch(e){return {ok:false,error:String(e.message||e).slice(0,160)};}});
}
module.exports={decode,register};
