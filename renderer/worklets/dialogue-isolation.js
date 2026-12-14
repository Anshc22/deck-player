import createRNNoise from '../vendor/rnnoise/rnnoise-sync.js';
import '../shared/audio-tools.js';
// One shared, locally bundled model; each slot owns its state and frame buffer.
let model;
class DialogueIsolation extends AudioWorkletProcessor {
  constructor(){super();this.state=0;this.ptr=0;this.dead=false;this.elapsed=0;this.samples=0;this.vad=0;
    try{model ||= createRNNoise();this.state=model._rnnoise_create(0);this.ptr=model._malloc(480*4);if(!this.state||!this.ptr)throw new Error('Model allocation failed');
      this.adapter=new globalThis.DeckAudioTools.NoiseFrames(sampleRate,frame=>{const offset=this.ptr>>2;model.HEAPF32.set(frame,offset);this.vad=model._rnnoise_process_frame(this.state,this.ptr,this.ptr);frame.set(model.HEAPF32.subarray(offset,offset+480));});
      this.port.postMessage({type:'ready',sampleRate,latencyMs:20+128/sampleRate*1000});
    }catch(e){this.port.postMessage({type:'error',message:String(e.message||e)});this.dispose();}
    this.port.onmessage=e=>{if(e.data?.type==='dispose')this.dispose();};
  }
  dispose(){if(this.dead)return;this.dead=true;if(this.state)model._rnnoise_destroy(this.state);if(this.ptr)model._free(this.ptr);this.state=this.ptr=0;this.port.close();}
  process(inputs,outputs){if(this.dead)return false;const out=outputs[0],input=inputs[0];if(!out?.length)return true;const size=out[0].length,start=Date.now();
    try{for(let k=0;k<size;k++){let x=0;for(let c=0;c<input.length;c++)x+=input[c][k]||0;this.adapter.input(input.length?x/input.length:0);}for(let k=0;k<size;k++){const x=this.adapter.output();for(let c=0;c<out.length;c++)out[c][k]=x;}
      this.elapsed+=Date.now()-start;this.samples+=size;if(this.samples>=sampleRate){this.port.postMessage({type:'stats',budgetPercent:this.elapsed/(this.samples/sampleRate*1000)*100,frames:this.adapter.frames,vad:this.vad});this.samples=0;this.elapsed=0;}
    }catch(e){this.port.postMessage({type:'error',message:String(e.message||e)});this.dispose();return false;}return true;
  }
}
registerProcessor('deck-dialogue-isolation',DialogueIsolation);
