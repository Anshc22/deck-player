(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DeckAudioTools=api;})(globalThis,function(){
  'use strict';
  const presets={reference:{name:'Reference',eq:[0,0,0,0,0],threshold:0,ratio:1},speech:{name:'Speech',eq:[-5,-2,3,3,-2],threshold:-22,ratio:3},music:{name:'Music',eq:[2,0,-1,1,2],threshold:0,ratio:1},night:{name:'Night',eq:[-4,-1,2,0,-4],threshold:-30,ratio:6}};
  function variant(value){const p=presets[value?.preset]||presets.reference;return {preset:Object.hasOwn(presets,value?.preset)?value.preset:'reference',eq:p.eq.map((v,k)=>Number.isFinite(+value?.eq?.[k])?Math.max(-12,Math.min(12,+value.eq[k])):v),threshold:p.threshold,ratio:p.ratio,match:value?.match!==false};}
  // The same source is sampled before and after the candidate effects. Never
  // boost beyond modest headroom or try to normalize silence.
  function matchDb(input,output){if(!Number.isFinite(input)||!Number.isFinite(output)||input<-65||output<-65)return null;return Math.max(-12,Math.min(6,input-output,-1-output));}
  class Resampler {
    constructor(from,to,emit){this.step=from/to;this.emit=emit;this.index=-1;this.next=0;this.last=0;}
    push(x){const i=++this.index;if(i===0){this.emit(x);this.next=this.step;}else while(this.next<=i){this.emit(this.last+(x-this.last)*(this.next-i+1));this.next+=this.step;}this.last=x;}
  }
  class NoiseFrames {
    constructor(rate,process){this.frame=new Float32Array(480);this.count=0;this.queue=new Float32Array(16384);this.read=0;this.write=0;this.available=0;this.frames=0;
      this.up=new Resampler(48000,rate,x=>{if(this.available===this.queue.length){this.read=(this.read+1)%this.queue.length;this.available--;}this.queue[this.write]=Number.isFinite(x)?x:0;this.write=(this.write+1)%this.queue.length;this.available++;});
      this.down=new Resampler(rate,48000,x=>{this.frame[this.count++]=x*32768;if(this.count===480){process(this.frame);this.frames++;for(let j=0;j<480;j++)this.up.push(this.frame[j]/32768);this.count=0;}});
    }
    input(x){this.down.push(Number.isFinite(x)?x:0);}
    output(){if(!this.available)return 0;const x=this.queue[this.read];this.read=(this.read+1)%this.queue.length;this.available--;return x;}
  }
  return {presets,variant,matchDb,Resampler,NoiseFrames};
});
