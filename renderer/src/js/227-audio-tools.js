  // Native audio comparison, dialogue quality and an inspection of the live graph.
  const AT={core:window.DeckAudioTools,modules:new WeakMap(),previews:new Map(),dialog:null};
  async function atLoadModule(ac){
    // Electron's forwarded HTTP protocol cannot fetch AudioWorklet modules.
    // Fetch the three trusted local assets in the page and use module blobs;
    // keep the vendor source intact and release every URL after evaluation.
    const paths=['vendor/rnnoise/rnnoise-sync.js','shared/audio-tools.js','worklets/dialogue-isolation.js'],urls=[];
    try{const texts=await Promise.all(paths.map(async path=>{const r=await fetch(new URL(path,location.href));if(!r.ok)throw new Error('Could not load '+path+' ('+r.status+')');return r.text();}));
      const blob=text=>{const u=URL.createObjectURL(new Blob([text],{type:'application/javascript'}));urls.push(u);return u;};
      const vendor=blob(texts[0]),helper=blob(texts[1]),entry=blob(texts[2].replace("'../vendor/rnnoise/rnnoise-sync.js'",JSON.stringify(vendor)).replace("'../shared/audio-tools.js'",JSON.stringify(helper)));
      await ac.audioWorklet.addModule(entry);
    }finally{urls.forEach(u=>URL.revokeObjectURL(u));}
  }
  function atDevice(n){const sink=n?.route?.id||deckAC?.sinkId;return typeof sink==='string'&&sink&&sink!=='default'?sink:'default';}
  function atDeviceName(id){return id==='default'?'System default output':AP.devLabel?.[id]||'Selected output device';}
  function atLibrary(){const v=fxRead('deck_listening_variants_v1',{});return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}
  function atVariant(i,n){const p=AT.previews.get(i),device=atDevice(n);return AT.core.variant(p&&p.owner===slots[i]&&p.source===slots[i]?.url&&p.media===n?.media&&p.device===device?p.value:deckSlotAudio(i).listening?.[device]);}
  function atDisconnect(n){try{n?.disconnect();} catch (_e) { deckDebugCatch('227-audio-tools', _e); }}
  function atMeter(ac,src){
    const shelf=ac.createBiquadFilter(),hp=ac.createBiquadFilter(),split=ac.createChannelSplitter(2),left=ac.createAnalyser(),right=ac.createAnalyser(),sink=ac.createGain();
    shelf.type='highshelf';shelf.frequency.value=1500;shelf.gain.value=4;hp.type='highpass';hp.frequency.value=38;hp.Q.value=.5;
    left.fftSize=right.fftSize=Math.min(32768,2**Math.ceil(Math.log2(ac.sampleRate*.1)));sink.gain.value=0;
    src.connect(shelf);shelf.connect(hp);hp.connect(split);split.connect(left,0);split.connect(right,1);left.connect(sink);right.connect(sink);sink.connect(ac.destination);
    const l=new Float32Array(left.fftSize),r=new Float32Array(left.fftSize),blocks=[];
    return {tick(){left.getFloatTimeDomainData(l);right.getFloatTimeDomainData(r);let power=0;const count=Math.min(l.length,Math.round(ac.sampleRate*.1));for(let k=l.length-count;k<l.length;k++)power+=l[k]*l[k]+r[k]*r[k];blocks.push(power/count);if(blocks.length>4)blocks.shift();return blocks.length<4?-Infinity:apLufs(blocks.reduce((a,b)=>a+b,0)/blocks.length);},dispose(){try{src.disconnect(shelf);} catch (_e) { deckDebugCatch('227-audio-tools', _e); }[shelf,hp,split,left,right,sink].forEach(atDisconnect);}};
  }
  function atBuild(n){
    const ac=n.src.context,g=v=>{const x=ac.createGain();x.gain.value=v;return x;},f={input:g(1),dry:g(1),wet:g(0),sum:g(1),match:g(1),output:g(1),comp:ac.createDynamicsCompressor(),eq:[],noise:null,state:'off',generation:0,disposed:false,device:atDevice(n),db:0,matchState:'Off',stats:null};
    f.input.connect(f.dry);f.dry.connect(f.sum);f.wet.connect(f.sum);let head=f.sum;
    EQ_SPEC.forEach(spec=>{const b=ac.createBiquadFilter();b.type=spec.type;b.frequency.value=spec.frequency;if(spec.Q)b.Q.value=spec.Q;b.gain.value=0;head.connect(b);head=b;f.eq.push(b);});
    f.comp.threshold.value=0;f.comp.ratio.value=1;f.comp.attack.value=.006;f.comp.release.value=.18;head.connect(f.comp);f.comp.connect(f.match);f.match.connect(f.output);n.audioTools=f;return f;
  }
  function atNoiseOff(f){f.generation++;f.state='off';f.error='';f.stats=null;f.latencyMs=0;if(f.noise){try{f.noise.port.postMessage({type:'dispose'});f.noise.port.close();} catch (_e) { deckDebugCatch('227-audio-tools', _e); }try{f.input.disconnect(f.noise);} catch (_e) { deckDebugCatch('227-audio-tools', _e); }atDisconnect(f.noise);f.noise=null;}f.wet.gain.setTargetAtTime(0,f.input.context.currentTime,.02);f.dry.gain.setTargetAtTime(1,f.input.context.currentTime,.02);clearTimeout(f.timeout);}
  async function atNoiseOn(i,n,f){
    if(f.state==='loading'||f.state==='active'||f.state==='failed')return;
    const ac=n.src.context,generation=++f.generation;f.state='loading';f.error='';
    const current=()=>!f.disposed&&f.generation===generation&&deckAudioNodes[i]===n&&f.source===slots[i]?.url&&deckSlotAudio(i).dlgMode==='isolate';
    const fail=error=>{if(!current())return;atNoiseOff(f);f.state='failed';f.error=String(error?.message||error).slice(0,180);};
    try{
      if(!ac.audioWorklet)throw new Error('AudioWorklet is unavailable in this player');
      let module=AT.modules.get(ac);if(!module){module=atLoadModule(ac);AT.modules.set(ac,module);module.catch(()=>AT.modules.delete(ac));}
      await module;if(!current())return;
      const node=new AudioWorkletNode(ac,'deck-dialogue-isolation',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit'});f.noise=node;
      node.onprocessorerror=()=>fail('The speech processor stopped; original audio restored.');
      node.port.onmessage=e=>{if(!current())return;const d=e.data;if(d.type==='error')fail(d.message);else if(d.type==='ready'){clearTimeout(f.timeout);f.state='active';f.latencyMs=d.latencyMs;f.dry.gain.setTargetAtTime(0,ac.currentTime,.02);f.wet.gain.setTargetAtTime(1,ac.currentTime,.02);}else if(d.type==='stats')f.stats=d;};
      f.input.connect(node);node.connect(f.wet);f.timeout=setTimeout(()=>fail('Speech processor did not become ready. Retry the mode.'),10000);
    }catch(e){fail(e);}
  }
  function atApply(i){
    const n=deckAudioNodes[i];if(!n)return;let f=n.audioTools;
    n._atDevice=atDevice(n);n._atSource=slots[i]?.url;n._atNoAudio=deckNativeMedia(i)?._deckInfo?.audio?.length===0;
    if(n._atNoAudio){if(f){atDispose(f);n.audioTools=null;deckWireChan(i,n,n.ch||'stereo');}return;}
    if(f&&f.source!==slots[i]?.url){atDispose(f);n.audioTools=null;AT.previews.delete(i);f=null;deckWireChan(i,n,n.ch||'stereo');}
    const v=atVariant(i,n),isolate=deckSlotAudio(i).dlgMode==='isolate';
    if(!f&&(isolate||v.preset!=='reference')){f=atBuild(n);f.source=slots[i]?.url;deckWireChan(i,n,n.ch||'stereo');}
    if(!f)return;const ac=n.src.context,signature=JSON.stringify(v);f.device=atDevice(n);
    if(signature!==f.signature){f.signature=signature;f.variant=v;f.eq.forEach((b,k)=>b.gain.setTargetAtTime(v.eq[k],ac.currentTime,.03));f.comp.threshold.setTargetAtTime(v.threshold,ac.currentTime,.03);f.comp.ratio.setTargetAtTime(v.ratio,ac.currentTime,.03);f.comp.knee.setTargetAtTime(v.ratio>1?12:0,ac.currentTime,.03);f.db=0;f.match.gain.setTargetAtTime(1,ac.currentTime,.03);
      f.meters?.forEach(m=>m.dispose());f.meters=null;f.matchState=v.preset!=='reference'&&v.match?'Warming up':'Off';
      if(v.preset!=='reference'&&v.match)f.meters=[atMeter(ac,f.sum),atMeter(ac,f.comp)];
    }
    if(isolate)atNoiseOn(i,n,f);else if(f.state!=='off')atNoiseOff(f);
  }
  const atWire=deckWireChan;
  deckWireChan=function(i,n,mode){const f=n.audioTools;if(!f||f.disposed)return atWire.apply(this,arguments);const base=n.matrixSrc||n.delay;atDisconnect(base);base.connect(f.input);const old=n.matrixSrc;n.matrixSrc=f.output;try{return atWire.call(this,i,n,mode);}finally{n.matrixSrc=old;}};
  const atApplyBase=deckApplySlotAudio;
  deckApplySlotAudio=function(i){const r=atApplyBase.apply(this,arguments);try{atApply(i);}catch(e){deckWarn('audio-tools:apply',e);}return r;};
  function atDispose(f){f.disposed=true;atNoiseOff(f);f.meters?.forEach(m=>m.dispose());[f.input,f.dry,f.wet,f.sum,...f.eq,f.comp,f.match,f.output].forEach(atDisconnect);}
  const atTeardown=deckTeardownSlotAudio;
  deckTeardownSlotAudio=function(i){const f=deckAudioNodes[i]?.audioTools;if(f)atDispose(f);AT.previews.delete(i);return atTeardown.apply(this,arguments);};
  const atDialogueBase=deckDialogueSet;
  deckDialogueSet=function(i,level){i=typeof i==='number'?i:activeSlot;if(deckNativeMedia(i))deckSaveSlotAudio(i,{dlgMode:'center'});return atDialogueBase.call(this,i,level);};
  function atDialogue(i,mode){if(!deckNativeMedia(i))return false;if(mode==='isolate'){deckSaveSlotAudio(i,{dlgMode:'isolate',dlg:0});deckAttachSlotAudio(i);deckApplySlotAudio(i);renderMixer();return true;}return deckDialogueSet(i,mode==='strong'?2:mode==='light'?1:0);}
  function atPreview(i,value,token){const n=deckAudioNodes[i];if(!n||!deckNativeMedia(i))return false;const old=AT.previews.get(i);AT.previews.set(i,{owner:slots[i],source:slots[i]?.url,media:n.media,device:atDevice(n),value:AT.core.variant(value),token:token||old?.token});atApply(i);return true;}
  function atCancel(i,token){const p=AT.previews.get(i);if(!p||token&&p.token!==token)return;AT.previews.delete(i);if(p.owner===slots[i]&&p.media===deckAudioNodes[i]?.media)atApply(i);}
  function atSave(i,name){const n=deckAudioNodes[i],p=AT.previews.get(i);if(!n||!p||p.owner!==slots[i]||p.source!==slots[i]?.url||p.media!==n.media||p.device!==atDevice(n))return false;
    const listening=Object.assign({},deckSlotAudio(i).listening,{[p.device]:p.value});deckSaveSlotAudio(i,{listening});
    const library=atLibrary(),device=Object.assign({},library[p.device]);name=String(name||AT.core.presets[p.value.preset].name).trim().slice(0,60)||'My variant';Object.defineProperty(device,name,{value:p.value,enumerable:true,configurable:true,writable:true});
    const names=Object.keys(device);while(names.length>30)delete device[names.shift()];Object.defineProperty(library,p.device,{value:device,enumerable:true,configurable:true,writable:true});fxSave('deck_listening_variants_v1',library);AT.previews.delete(i);atApply(i);return true;
  }
  function atSnapshot(i){
    const s=slots[i],n=deckAudioNodes[i],m=deckNativeMedia(i),st=deckPlaybackSlotAudio(i),f=n?.audioTools,device=atDevice(n),track=m?._deckInfo?.audio?.find(a=>a.n===(m._plTrack||0));
    if(!s?.url)return {native:false,available:false,steps:[{name:'Source',detail:'Empty slot'}]};
    const steps=[{name:'Source',detail:(s.label||s.url)+(m?' · native media':' · embedded provider player')}];
    if(!m){steps.push({name:'Provider audio',detail:'Deck cannot inspect or process this embedded audio. Native EQ, presets, speech isolation, delay and device routing are unavailable.'},{name:'Destination',detail:'Managed by the embedded player and system output'});return {native:false,available:false,steps};}
    steps.push({name:'Audio track',detail:track?[track.title||'Track '+(track.n+1),track.lang,track.name,track.layout].filter(Boolean).join(' · '):m._deckInfo?.audio?.length===0?'No audio track':m.audioTracks?.length?Array.from(m.audioTracks).filter(t=>t.enabled).map(t=>t.label||t.language||'Default track').join(', '):'Browser-selected track (metadata unavailable)'});
    if(m._deckInfo?.audio?.length===0){steps.push({name:'Native adjustments',detail:'This source has no audio track. Listening presets, dialogue processing and audio delay are unavailable.'});return {native:true,available:false,steps,device};}
    if(m._plBridge){steps.push({name:'Compatibility audio',detail:m._plBridge.node?'Decoded compatibility audio feeds the same slot delay and effects.':'Compatibility audio is waiting to join the native mixer; effects are unavailable until attached.'});if(!m._plBridge.node)return {native:true,available:false,steps,device};}
    if(!n){steps.push({name:'Native mixer',detail:'Not attached yet. Start playback to enable native processing.'});return {native:true,available:false,steps,device};}
    steps.push({name:'Delay',detail:Math.round(n.delay.delayTime.value*1000)+' ms'},{name:'Slot EQ',detail:n.eq.map(b=>b.gain.value.toFixed(1)+' dB').join(' / ')},{name:'Compressor',detail:(st.night?'Night mode':st.comp?'Compression':'Pass-through')+' · '+n.comp.threshold.value.toFixed(1)+' dB / '+n.comp.ratio.value.toFixed(1)+':1'},{name:'Centre dialogue',detail:DLG_LEVELS[dlgLevel(i)].name+' · lightweight stereo mid/side voice lift'},
      {name:'Speech isolation',detail:st.dlgMode==='isolate'?(f?.state||'Waiting')+(f?.error?' · '+f.error:'')+' · RNNoise, mono speech/noise reduction; music and overlapping voices may remain. '+(f?.state==='active'?'Estimated added buffering/processing '+f.latencyMs.toFixed(1)+' ms. '+(f.stats?'Approx. '+f.stats.budgetPercent.toFixed(1)+'% of one audio processing budget (not system CPU).':'Waiting for processing-cost samples.'):f?.state==='failed'?'Original audio restored. Choose Off, then isolation to retry.':'Loading model; original audio remains active.'):'Off · no model running'},
      {name:'Listening preset',detail:(AT.core.presets[atVariant(i,n).preset].name)+(AT.previews.has(i)?' · preview':' · saved / reference')+' · '+(f?.variant?.eq||[0,0,0,0,0]).join(' / ')+' dB'},
      {name:'Level matching',detail:f?.meters?f.matchState+' · '+f.db.toFixed(1)+' dB · approximate K-weighted perceived level':'Off'},
      {name:'Channel matrix',detail:n.ch||'stereo'},{name:'Duck / loudness leveling',detail:(n.apg?.gain.value??1).toFixed(2)+'× gain'},{name:'Stereo width',detail:Math.round((n.aps?.w??1)*100)+'%'},{name:'Pan',detail:(n.pan?.pan.value||0).toFixed(2)},{name:'Slot volume / mute / focus / boost',detail:n.gain.gain.value.toFixed(2)+'× effective gain'});
    const routed=!!n.route?.id,from=typeof deckAudioFrom==='function'?deckAudioFrom(i):-1;
    if(routed)steps.push({name:'Slot output',detail:atDeviceName(device)+' · dedicated route bypasses master EQ and master limiter'+(n.route.el.paused?' · output player paused':'')});
    else if(from>=0&&deckAudioNodes[from])steps.push({name:'Audio routing',detail:'Into slot '+(from+1)+' at its meter, before that slot\'s ducking, width, pan and gain. Destination follows that slot.'});
    else steps.push({name:'Master processing',detail:'Master EQ → stereo width / balance → clip guard → '+(deckMasterLimiterOn()?'limiter':'limiter bypass')},{name:'Destination',detail:atDeviceName(device)});
    if(st.out&&st.out!=='default'&&st.out!==n.route?.id)steps.push({name:'Requested output',detail:atDeviceName(st.out)+' · '+(n.routing?'switching; not active yet':'not active')});
    return {native:true,available:true,device,mode:st.dlgMode==='isolate'?'isolate':dlgLevel(i)?'center':'off',noiseState:f?.state||'off',latencyMs:f?.latencyMs||0,cost:f?.stats?.budgetPercent??null,preset:atVariant(i,n),matching:f?.matchState||'Off',matchDb:f?.db||0,context:n.src.context.state,baseLatencyMs:(n.src.context.baseLatency||0)*1000,outputLatencyMs:(n.src.context.outputLatency||0)*1000,steps};
  }
  function atOpen(i=activeSlot){
    AT.dialog?._atCancel?.();AT.dialog?.remove();const bd=fxDialog('audioToolsDialog','Audio tools · slot '+(i+1));AT.dialog=bd;const body=bd.querySelector('.fx-body'),status=bd.querySelector('.fx-status'),token={},owner=slots[i],source=slots[i]?.url,media=deckNativeMedia(i);let selected=atVariant(i,deckAudioNodes[i]);bd._atCancel=()=>atCancel(i,token);
    body.innerHTML='<p class="hint">Compare speech, music and night presets at an approximately matched perceived level. Matching warms up for 400 ms and needs audible material. Your existing slot EQ and volume remain in effect.</p><div class="at-availability" role="status"></div><fieldset class="at-dialogue"><legend>Dialogue quality</legend><select aria-label="Dialogue quality"><option value="off">Off</option><option value="light">Centre boost · light (low cost)</option><option value="strong">Centre boost · strong (low cost)</option><option value="isolate">Speech isolation · RNNoise (higher cost, mono)</option></select><p class="hint">Speech isolation runs locally. It reduces background noise; music and overlapping voices may remain. Added buffering/processing is about 20–23 ms, plus your output device latency. Mode changes apply immediately.</p></fieldset><fieldset class="at-comparison"><legend>Listening preset comparison</legend><div class="at-preset-buttons"></div><label><input type="checkbox" class="at-match" checked> Match perceived level (estimate)</label><div class="at-eq"></div><label>Variant name<input class="at-name" maxlength="60" placeholder="My listening variant"></label><div class="at-saved"></div><div class="at-save-actions"></div><p class="at-match-status" role="status"></p></fieldset><h3>Current processing order</h3><p class="hint">This follows the live native graph. Output latency is reported separately from effect buffering.</p><p class="at-context"></p><ol class="at-chain"></ol>';
    const quality=body.querySelector('.at-dialogue select'),comparison=body.querySelector('.at-comparison'),buttons=body.querySelector('.at-preset-buttons'),match=body.querySelector('.at-match'),eq=body.querySelector('.at-eq'),saved=body.querySelector('.at-saved'),name=body.querySelector('.at-name');
    quality.value=deckSlotAudio(i).dlgMode==='isolate'?'isolate':dlgLevel(i)===2?'strong':dlgLevel(i)===1?'light':'off';quality.onchange=()=>{if(slots[i]===owner&&slots[i]?.url===source&&deckNativeMedia(i)===media)atDialogue(i,quality.value);};
    const preview=()=>{if(slots[i]!==owner||slots[i]?.url!==source||deckNativeMedia(i)!==media||atDevice(deckAudioNodes[i])!==lastDevice){status.textContent='The player or output changed. Select a preset again.';return false;}if(!atPreview(i,selected,token)){status.textContent='Start native playback before comparing.';return false;}return true;};
    const reflect=()=>{match.checked=selected.match;buttons.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===selected.preset)));eq.querySelectorAll('input').forEach((e,k)=>{e.value=selected.eq[k];e.nextElementSibling.textContent=selected.eq[k]+' dB';});};
    Object.entries(AT.core.presets).forEach(([key,p])=>{const b=fxButton(key==='reference'?'A · Reference':'B · '+p.name,()=>{selected=AT.core.variant({preset:key,match:match.checked});reflect();preview();});b.dataset.preset=key;buttons.append(b);});
    [105,400,1500,4000,10000].forEach((hz,k)=>{const label=document.createElement('label');label.textContent=(hz>=1000?hz/1000+' kHz':hz+' Hz')+' ';const input=document.createElement('input');input.type='range';input.min=-12;input.max=12;input.step=1;input.setAttribute('aria-label',hz+' Hz comparison EQ');const value=document.createElement('output');input.oninput=()=>{if(selected.preset==='reference')selected=AT.core.variant({preset:'music',eq:selected.eq,match:match.checked});selected.eq[k]=+input.value;reflect();preview();};label.append(input,value);eq.append(label);});
    match.onchange=()=>{selected.match=match.checked;preview();};
    const populateSaved=()=>{saved.replaceChildren();const library=atLibrary()[atDevice(deckAudioNodes[i])]||{};const select=document.createElement('select');select.setAttribute('aria-label','Saved device variants');select.append(new Option('Load a saved device variant',''));Object.keys(library).forEach(key=>select.append(new Option(key,key)));select.onchange=()=>{if(!select.value)return;selected=AT.core.variant(library[select.value]);name.value=select.value;reflect();preview();};saved.append(select);};populateSaved();
    body.querySelector('.at-save-actions').append(fxButton('Save and use for this device',()=>{if(!AT.previews.has(i)&&!preview())return;if(atSave(i,name.value)){status.textContent='Saved for '+atDeviceName(atDevice(deckAudioNodes[i]))+'.';populateSaved();}else status.textContent='The player or output changed. Select a preset again.';}),fxButton('Cancel preview',()=>{atCancel(i,token);selected=atVariant(i,deckAudioNodes[i]);reflect();status.textContent='Saved listening settings restored.';}));reflect();
    let lastDevice=atDevice(deckAudioNodes[i]);
    const refresh=()=>{const snap=atSnapshot(i),changed=slots[i]!==owner||slots[i]?.url!==source||deckNativeMedia(i)!==media;comparison.disabled=!snap.available||changed;quality.disabled=!snap.available||changed;body.querySelector('.at-availability').textContent=changed?'This slot changed. Reopen Audio tools for the new player.':snap.available?'Output: '+atDeviceName(snap.device):snap.steps.at(-1)?.detail||'Native playback required';
      if(lastDevice!==snap.device&&snap.available){atCancel(i,token);selected=atVariant(i,deckAudioNodes[i]);lastDevice=snap.device;reflect();populateSaved();status.textContent='Output changed; preview cancelled. Variants now refer to '+atDeviceName(lastDevice)+'.';}
      body.querySelector('.at-match-status').textContent='Level match: '+snap.matching+(snap.available?' · '+snap.matchDb.toFixed(1)+' dB':'');body.querySelector('.at-context').textContent=snap.available?'Mixer '+snap.context+' · context buffering '+snap.baseLatencyMs.toFixed(1)+' ms · output latency '+snap.outputLatencyMs.toFixed(1)+' ms (when reported)':'';
      const chain=body.querySelector('.at-chain');chain.replaceChildren(...snap.steps.map(step=>{const li=document.createElement('li'),strong=document.createElement('strong');strong.textContent=step.name;li.append(strong,document.createTextNode(' · '+step.detail));return li;}));};refresh();
    const timer=fxInterval(bd,refresh,500),observer=new MutationObserver(()=>{if(!bd.isConnected){clearInterval(timer);atCancel(i,token);observer.disconnect();if(AT.dialog===bd)AT.dialog=null;}});observer.observe(document.body,{childList:true,subtree:true});
    return bd;
  }
  setInterval(()=>{for(let i=0;i<MAX_SLOTS;i++){
    const n=deckAudioNodes[i];if(!n)continue;
    // A saved preset must activate on a device switch even when this player
    // has never needed an effects stage on its previous output.
    if(n._atDevice!==atDevice(n)||n._atSource!==slots[i]?.url||n._atNoAudio!==(deckNativeMedia(i)?._deckInfo?.audio?.length===0)){atCancel(i);atApply(i);continue;}
    const f=n.audioTools;if(!f?.meters||n.src.context.state!=='running')continue;
    const input=f.meters[0].tick(),output=f.meters[1].tick(),db=AT.core.matchDb(input,output);f.matchState=db===null?'Waiting for audible material':'Matched (estimate)';
    if(db!==null){f.db=db;f.match.gain.setTargetAtTime(10**(db/20),n.src.context.currentTime,.2);}
  }},100);
  const atMixer=renderMixer;
  renderMixer=function(){const r=atMixer.apply(this,arguments);document.querySelectorAll('.mix-row[data-slot]').forEach(row=>{if(row.querySelector('.mix-audio-tools'))return;const i=+row.dataset.slot,b=fxButton('TOOLS',()=>atOpen(i));b.className='mix-audio-tools';b.title='Listening comparison, dialogue quality and audio processing order';row.append(b);});return r;};
  const atSlotPopup=openSlotPopup;
  openSlotPopup=function(i){const r=atSlotPopup.apply(this,arguments);const popup=Array.from(document.querySelectorAll('.slot-popup:not(.layout-popup):not(.pic-popup)')).at(-1);if(popup&&!popup.querySelector('.at-open')){const row=document.createElement('div');row.className='slot-popup-row';const lbl=document.createElement('span');lbl.textContent='Audio tools';const opts=document.createElement('span');opts.className='slot-popup-opts';const b=fxButton('Processing order…',()=>{popup.remove();atOpen(i);});b.className='at-open';opts.append(b);row.append(lbl,opts);popup.append(row);}return r;};
  fxCommand('Audio tools: compare presets, dialogue quality, processing order',()=>atOpen(activeSlot),'speech music night level match audio chain RNNoise output device');
  Object.assign(window.__deck25,{audioToolsNodes:i=>deckAudioNodes[i]?.audioTools,audioToolsOpen:atOpen,audioProcessing:atSnapshot,audioPresetPreview:atPreview,audioPresetCancel:atCancel,audioPresetSave:atSave,audioDialogueMode:atDialogue});
