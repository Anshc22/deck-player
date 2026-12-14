(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckFrameAnalysis=api;})(globalThis,function(){
 'use strict';
 function crop(data,width,height){
  const rows=new Uint8Array(height),cols=new Uint8Array(width);let sum=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const p=(y*width+x)*4,l=(data[p]*54+data[p+1]*183+data[p+2]*19)>>8;
   sum+=l;if(l>rows[y])rows[y]=l;if(l>cols[x])cols[x]=l;
  }
  if(sum/(width*height)<16)return null;
  let t=0,b=0,l=0,r=0;
  while(t<height&&rows[t]<26)t++;
  while(b<height-t&&rows[height-1-b]<26)b++;
  while(l<width&&cols[l]<26)l++;
  while(r<width-l&&cols[width-1-r]<26)r++;
  return {t:t/height,b:b/height,l:l/width,r:r/width};
 }
 return {crop};
});
