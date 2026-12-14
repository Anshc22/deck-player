'use strict';
const {ipcRenderer}=require('electron');
// No Node/Electron API is exposed to the remote page. Restore the initial
// pause before autoplay, then let genuine player gestures own playback.
let holdPause=new URLSearchParams(location.hash.slice(1)).get('deck-paused')==='1',last=0;
ipcRenderer.on('deck-yt-transport',(_event,state)=>{
  if(typeof state?.play!=='boolean')return;
  holdPause=!state.play;
  const video=document.querySelector('#movie_player video')||document.querySelector('video');
  if(video){if(state.play)video.play().catch(()=>{});else video.pause();}
});
for(const event of ['pointerdown','keydown'])addEventListener(event,()=>{holdPause=false;},{capture:true,passive:true});
function report(event){
  const video=document.querySelector('#movie_player video')||document.querySelector('video');
  if(!video||event?.target!==video)return;
  if(holdPause){video.autoplay=false;if(!video.paused)video.pause();}
  const now=Date.now();if(event.type==='timeupdate'&&now-last<250)return;last=now;
  if(!Number.isFinite(video.currentTime))return;
  ipcRenderer.sendToHost('deck-yt-playback',{id:new URLSearchParams(location.search).get('v'),t:video.currentTime,dur:Number.isFinite(video.duration)?video.duration:null,paused:video.paused,ended:video.ended,rate:video.playbackRate,important:['pause','seeked','ended'].includes(event.type)});
}
for(const event of ['loadedmetadata','playing','pause','seeked','durationchange','ratechange','ended','timeupdate'])document.addEventListener(event,report,true);
