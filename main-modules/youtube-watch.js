'use strict';
const path=require('node:path');
const {PARTITION:WEBSITE_PARTITION}=require('./website-browser');
// Only Deck-created fallback guests receive the isolated media-state preload.
function register(app){
  app.on('web-contents-created',(_event,contents)=>{
    contents.on('will-attach-webview',(_event,prefs,params)=>{
      if(params.partition===WEBSITE_PARTITION)return;
      let url;try{url=new URL(params.src);}catch{return;}
      if(url.protocol!=='https:'||!['www.youtube.com','youtube.com','m.youtube.com'].includes(url.hostname)||url.pathname!=='/watch'||new URLSearchParams(url.hash.slice(1)).get('deck-watch')!=='1')return;
      prefs.preload=path.join(__dirname,'youtube-watch-preload.js');
      prefs.nodeIntegration=false;prefs.contextIsolation=true;prefs.sandbox=true;
    });
  });
}
module.exports={register};
