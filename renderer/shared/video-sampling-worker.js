'use strict';
importScripts('frame-analysis.js');
let canvas,context,jobs=Promise.resolve();
async function sample({id,frame,width,height,mode}){
 try{
  if(!canvas){canvas=new OffscreenCanvas(width,height);context=canvas.getContext('2d',{willReadFrequently:true});}
  if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
  context.drawImage(frame,0,0,width,height);
  const result=mode==='jpeg'?await canvas.convertToBlob({type:'image/jpeg',quality:.6}):DeckFrameAnalysis.crop(context.getImageData(0,0,width,height).data,width,height);
  self.postMessage({id,result});
 }catch(error){self.postMessage({id,error:{name:error.name,message:error.message}});}
 finally{frame.close();}
}
// Serialize canvas reuse and encoding. The client bounds queued frame ownership.
self.onmessage=event=>{jobs=jobs.then(()=>sample(event.data));};
