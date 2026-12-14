'use strict';
const fs=require('node:fs'),path=require('node:path'),url=require('node:url'),crypto=require('node:crypto'),net=require('node:net'),cp=require('node:child_process');
function source(value){const u=new URL(String(value));if(u.username||u.password)throw Error('Credential-bearing addresses are not supported by the native engine.');if(u.protocol==='file:'){const file=url.fileURLToPath(u);if(!fs.statSync(file).isFile())throw Error('Media file not found.');return file;}if(['http:','https:'].includes(u.protocol)&&(/\.(mp4|mkv|m4v|webm|mov|avi|m3u8|mpd|mp3|m4a|flac|ogg|opus|wav|ts)$/i.test(u.pathname)||u.hostname==='127.0.0.1'&&/^\/stream\/[a-f\d]{40,64}\/\d+$/.test(u.pathname)))return u.href;throw Error('Use a local media file or a direct media/stream URL. Embedded provider pages keep their normal player.');}
function args(media,pipe,{position=0,paused=false,speed=1,volume=100,muted=false,silent=false,hwdec='',deband=false,docked=false,geometry='',ontop=false,audioDevice='',hdrPassthrough='',audioExclusive=false,subScale=1,subColor='',subBorderSize=null,subPos=null}={}){
  const out=['--no-config','--load-scripts=no','--ytdl=no','--access-references=no','--no-terminal','--keep-open=yes','--force-window=yes','--input-ipc-server='+pipe,'--start='+Math.max(0,Number(position)||0),'--pause='+(paused?'yes':'no'),'--speed='+Math.max(.1,Math.min(4,Number(speed)||1)),'--volume-max=100','--volume='+Math.max(0,Math.min(100,Number(volume)||0)),'--mute='+(muted||silent?'yes':'no')];
  if(hwdec&&/^(auto-safe|auto|d3d11va|nvdec|no)$/.test(hwdec))out.push('--hwdec='+hwdec);
  if(deband)out.push('--deband=yes');
  if(docked){out.push('--no-border','--ontop=yes','--keepaspect-window=no');}
  else if(ontop)out.push('--ontop=yes');
  if(geometry&&/^\d+x\d+[+-]\d+[+-]\d+$/.test(geometry))out.push('--geometry='+geometry);
  if(audioDevice&&typeof audioDevice==='string'&&audioDevice!=='default')out.push('--audio-device='+audioDevice);
  if(hdrPassthrough==='on')out.push('--target-colorspace-hint=yes','--hdr-compute-peak=no');
  else if(hdrPassthrough==='tonemap')out.push('--target-colorspace-hint=no','--tone-mapping=bt.2390','--hdr-compute-peak=yes');
  else if(hdrPassthrough==='auto')out.push('--target-colorspace-hint=auto');
  if(audioExclusive&&!silent)out.push('--audio-exclusive=yes');
  if(Number.isFinite(Number(subScale))&&Number(subScale)!==1&&Number(subScale)>=0.5&&Number(subScale)<=3)out.push('--sub-scale='+Number(subScale));
  if(typeof subColor==='string'&&/^#[0-9a-fA-F]{6,8}$/.test(subColor))out.push('--sub-color='+subColor);
  if(subBorderSize!==null&&subBorderSize!==''&&Number.isFinite(Number(subBorderSize))&&Number(subBorderSize)>=0&&Number(subBorderSize)<=6)out.push('--sub-border-size='+Number(subBorderSize));
  if(subPos!==null&&subPos!==''&&Number.isFinite(Number(subPos))&&Number(subPos)>=50&&Number(subPos)<=150)out.push('--sub-pos='+Math.round(Number(subPos)));
  out.push('--',media);
  return out;
}
const SHADER_PRESETS={
  off:{sharpen:0,contrast:0,gamma:0,saturation:0,deband:'no'},
  sharpen:{sharpen:0.65,contrast:2,gamma:0,saturation:0,deband:'no'},
  clarity:{sharpen:0.9,contrast:4,gamma:1,saturation:3,deband:'yes'},
  vivid:{sharpen:0.45,contrast:6,gamma:0,saturation:14,deband:'yes'},
  'night-cinema':{sharpen:0.25,contrast:-3,gamma:4,saturation:-4,deband:'yes'}
};
function create({config=()=>({}),spawn=cp.spawn,connect=net.createConnection,onState=()=>{},silent=false}={}){
  const sessions=new Map(),starts=new Map(),cancelled=new Set();let closed=false;
  function publish(s){if(s.publishTimer||s.closed)return;s.publishTimer=setTimeout(()=>{s.publishTimer=null;if(!s.closed)onState(s.owner,{slot:s.slot,session:s.id,state:{...s.state}});},180);}
  function finish(s,error){error=error||s.error;if(s.closed)return;s.closed=true;if(!s.exited&&!s.child.killed)try{s.child.kill();}catch(_){}clearTimeout(s.killTimer);clearTimeout(s.publishTimer);s.socket?.destroy();for(const pending of s.pending.values()){clearTimeout(pending.timer);pending.reject(Error(error||'Native player closed.'));}s.pending.clear();if(sessions.get(s.owner)===s)sessions.delete(s.owner);onState(s.owner,{slot:s.slot,session:s.id,closed:true,error:error||''});}
  function command(s,values){if(s.closed||!s.socket) return Promise.reject(Error('Native player is not connected.'));const id=++s.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{s.pending.delete(id);reject(Error('Native player did not acknowledge the command.'));},5000);s.pending.set(id,{resolve,reject,timer});s.socket.write(JSON.stringify({command:values,request_id:id})+'\n');});}
  async function stop(owner,id){const s=sessions.get(owner);if(!s||id&&s.id!==id)return {ok:true};if(s.stopping)return s.stopping;s.stopping=new Promise(resolve=>{s.child.once('exit',()=>resolve({ok:true}));s.killTimer=setTimeout(()=>{if(!s.child.killed)s.child.kill();finish(s);resolve({ok:true});},1500);try{s.socket?.write(JSON.stringify({command:['quit']})+'\n');}catch(_){}});return s.stopping;}
  async function applyPreset(s,presetName){
    const p=SHADER_PRESETS[presetName]||SHADER_PRESETS.off;
    for(const [k,v] of Object.entries(p))await command(s,['set_property',k,v]).catch(()=>{});
    s.state.shaderPreset=SHADER_PRESETS[presetName]?presetName:'off';
    s.state.deband=p.deband==='yes';
    publish(s);
  }
  async function startSession(owner,slot,media,options={}){
    if(closed||cancelled.has(owner))throw Error('Native engine is closing.');const executable=String(config().path||'');if(!path.isAbsolute(executable)||path.basename(executable).toLowerCase()!=='mpv.exe'||!fs.statSync(executable).isFile())throw Error('Choose an installed mpv.exe in Native playback engine first.');const target=source(media),previous=sessions.get(owner);if(previous){await stop(owner);finish(previous);}
    const hdrPassthrough=['auto','on','tonemap'].includes(options.hdrPassthrough)?options.hdrPassthrough:'auto';
    const audioExclusive=!!(options.audioExclusive&&!silent);
    const subScale=Number.isFinite(Number(options.subScale))?Math.max(0.5,Math.min(3,Number(options.subScale))):1;
    const subColor=/^#[0-9a-fA-F]{6,8}$/.test(String(options.subColor||''))?String(options.subColor):'#ffffff';
    const subBorderSize=Number.isFinite(Number(options.subBorderSize))?Math.max(0,Math.min(6,Number(options.subBorderSize))):2;
    const subPos=Number.isFinite(Number(options.subPos))?Math.max(50,Math.min(150,Math.round(Number(options.subPos)))):100;
    if(closed||cancelled.has(owner))throw Error('Native engine is closing.');const id=crypto.randomUUID(),pipe='\\\\.\\pipe\\deck-mpv-'+id,child=spawn(executable,args(target,pipe,{...options,hdrPassthrough,audioExclusive,subScale,subColor,subBorderSize,subPos,silent}),{windowsHide:false,stdio:'ignore'}),s={id,owner,slot,child,pipe,state:{pause:!!options.paused,speed:options.speed||1,volume:options.volume??100,mute:!!options.muted||silent,physicalOutputMuted:silent,hwdec:options.hwdec||'auto-safe',deband:!!options.deband,docked:!!options.docked,ontop:!!(options.docked||options.ontop),shaderPreset:options.shaderPreset||'off',hdrPassthrough,audioExclusive,subScale,subColor,subBorderSize,subPos,lastScreenshot:null,'audio-delay':0,'sub-delay':0},pending:new Map(),sequence:0,closed:false,socket:null};sessions.set(owner,s);child.once('error',()=>finish(s,'Could not launch the selected mpv executable.'));child.once('exit',()=>{s.exited=true;finish(s);});
    try{
      await new Promise((resolve,reject)=>{const until=Date.now()+10000;function attempt(){if(s.closed){reject(Error('Native player closed before connecting.'));return;}const socket=connect(pipe);let connected=false;socket.once('connect',()=>{connected=true;s.socket=socket;let buffer='';socket.on('data',data=>{buffer+=data.toString('utf8');if(buffer.length>1024*1024){finish(s,'Native player response exceeded the limit.');return;}let cut;while((cut=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,cut);buffer=buffer.slice(cut+1);try{const event=JSON.parse(line),pending=s.pending.get(event.request_id);if(pending){clearTimeout(pending.timer);s.pending.delete(event.request_id);event.error==='success'?pending.resolve(event.data):pending.reject(Error('Native player: '+event.error));}if(event.event==='property-change'){s.state[event.name]=event.data;publish(s);}if(event.event==='end-file'&&event.reason==='error'){s.error='mpv could not play this source. Check its codecs or use the built-in player.';stop(s.owner,s.id);}}catch(_){}}});socket.on('close',()=>finish(s));resolve();});socket.on('error',()=>{socket.destroy();if(connected){finish(s,'Native player connection closed.');return;}if(Date.now()>=until){reject(Error('Native player IPC did not become available.'));}else setTimeout(attempt,120);});}attempt();});
      if(s.closed||sessions.get(owner)!==s)throw Error('Native player request was superseded.');for(const [index,property]of ['time-pos','duration','pause','speed','volume','mute','track-list','video-params','eof-reached','hwdec-current','deband','ontop','audio-delay','sub-delay','target-colorspace-hint','audio-exclusive','sub-scale','sub-color','sub-border-size','sub-pos'].entries())await command(s,['observe_property',index+1,property]).catch(()=>{});
      if(options.shaderPreset&&options.shaderPreset!=='off')await applyPreset(s,options.shaderPreset);
      publish(s);return {ok:true,session:id,state:s.state};
    }catch(error){finish(s,error.message);throw error;}
  }
  async function control(owner,id,action,value){
    const s=sessions.get(owner);if(!s||s.id!==id)throw Error('This native player session changed.');
    if(action==='stop')return stop(owner,id);
    if(action==='frame-step'||action==='frame-back-step'){await command(s,[action]);return {ok:true};}
    if(action==='shaderPreset'){if(!SHADER_PRESETS[value])throw Error('Unsupported shader preset.');await applyPreset(s,value);return {ok:true};}
    if(action==='docked'){
      const on=!!value;
      await command(s,['set_property','border',!on]).catch(()=>{});
      await command(s,['set_property','ontop',on]).catch(()=>{});
      s.state.docked=on;s.state.ontop=on;publish(s);return {ok:true};
    }
    if(action==='deband'){
      const on=!!value;
      await command(s,['set_property','deband',on?'yes':'no']);
      s.state.deband=on;publish(s);return {ok:true};
    }
    if(action==='hdrPassthrough'){
      if(!['auto','on','tonemap'].includes(value))throw Error('Unsupported HDR passthrough mode.');
      const hint=value==='on'?'yes':value==='tonemap'?'no':'auto';
      await command(s,['set_property','target-colorspace-hint',hint]).catch(()=>{});
      await command(s,['set_property','hdr-compute-peak',value==='on'?'no':'yes']).catch(()=>{});
      if(value==='tonemap')await command(s,['set_property','tone-mapping','bt.2390']).catch(()=>{});
      s.state.hdrPassthrough=value;s.state['target-colorspace-hint']=hint;publish(s);
      return {ok:true,hdrPassthrough:value};
    }
    if(action==='audioExclusive'){
      if(typeof value!=='boolean')throw Error('Unsupported exclusive audio mode.');
      const on=!!(value&&!silent);
      await command(s,['set_property','audio-exclusive',on?'yes':'no']);
      s.state.audioExclusive=on;s.state['audio-exclusive']=on?'yes':'no';publish(s);
      return {ok:true,audioExclusive:on};
    }
    if(action==='subStyle'){
      if(!value||typeof value!=='object')throw Error('Unsupported subtitle style payload.');
      if(value.scale!==undefined){
        const scale=Number(value.scale);
        if(!Number.isFinite(scale)||scale<0.5||scale>3)throw Error('Subtitle scale must be between 0.5 and 3.');
        await command(s,['set_property','sub-scale',scale]);
        s.state.subScale=scale;s.state['sub-scale']=scale;
      }
      if(value.color!==undefined){
        const color=String(value.color||'');
        if(!/^#[0-9a-fA-F]{6,8}$/.test(color))throw Error('Subtitle color must be a hex color.');
        await command(s,['set_property','sub-color',color]);
        s.state.subColor=color;s.state['sub-color']=color;
      }
      if(value.borderSize!==undefined){
        const border=Number(value.borderSize);
        if(!Number.isFinite(border)||border<0||border>6)throw Error('Subtitle border size must be between 0 and 6.');
        await command(s,['set_property','sub-border-size',border]);
        s.state.subBorderSize=border;s.state['sub-border-size']=border;
      }
      if(value.pos!==undefined){
        const pos=Math.round(Number(value.pos));
        if(!Number.isFinite(pos)||pos<50||pos>150)throw Error('Subtitle position must be between 50 and 150.');
        await command(s,['set_property','sub-pos',pos]);
        s.state.subPos=pos;s.state['sub-pos']=pos;
      }
      publish(s);
      return {ok:true,subStyle:{scale:s.state.subScale,color:s.state.subColor,borderSize:s.state.subBorderSize,pos:s.state.subPos}};
    }
    if(action==='screenshot'){
      const opts=(value&&typeof value==='object')?value:{mode:typeof value==='string'?value:'subtitles'};
      const mode=['subtitles','video','window'].includes(opts.mode)?opts.mode:'subtitles';
      const os=require('node:os');
      const tmpRoot=path.resolve(os.tmpdir());
      const insideTmp=p=>{const r=path.resolve(String(p||''));return !/^\\\\/.test(r)&&(r===tmpRoot||r.startsWith(tmpRoot+path.sep));};
      const dir=(opts.dir&&path.isAbsolute(String(opts.dir))&&insideTmp(opts.dir)&&fs.existsSync(String(opts.dir)))?path.resolve(String(opts.dir)):tmpRoot;
      const targetPath=(opts.path&&path.isAbsolute(String(opts.path))&&/\.png$/i.test(String(opts.path))&&insideTmp(opts.path))?path.resolve(String(opts.path)):path.join(dir,'deck-mpv-shot-'+Date.now()+'-'+Math.random().toString(36).slice(2,7)+'.png');
      await command(s,['screenshot-to-file',targetPath,mode]);
      const shot={path:targetPath,mode,timePos:s.state['time-pos']||0,at:Date.now()};
      let dataUrl=null;
      try{
        if(fs.existsSync(targetPath)){
          const buf=fs.readFileSync(targetPath);
          if(buf.length>0&&buf.length<12*1024*1024)dataUrl='data:image/png;base64,'+buf.toString('base64');
        }
      }catch(_){}
      s.state.lastScreenshot=shot;publish(s);
      return {ok:true,...shot,dataUrl};
    }
    const allowed={
      pause:v=>typeof v==='boolean',
      mute:v=>typeof v==='boolean',
      volume:v=>Number.isFinite(v)&&v>=0&&v<=100,
      speed:v=>Number.isFinite(v)&&v>=.1&&v<=4,
      'time-pos':v=>Number.isFinite(v)&&v>=0,
      aid:v=>v==='auto'||v==='no'||Number.isSafeInteger(v),
      sid:v=>v==='auto'||v==='no'||Number.isSafeInteger(v),
      hwdec:v=>/^(auto-safe|auto|d3d11va|nvdec|no)$/.test(String(v||'')),
      ontop:v=>typeof v==='boolean',
      border:v=>typeof v==='boolean',
      geometry:v=>typeof v==='string'&&/^\d+x\d+[+-]\d+[+-]\d+$/.test(v),
      'audio-delay':v=>Number.isFinite(v)&&v>=-10&&v<=10,
      'sub-delay':v=>Number.isFinite(v)&&v>=-30&&v<=30,
      'audio-device':v=>typeof v==='string'&&v.length<=160,
      'sub-scale':v=>Number.isFinite(v)&&v>=0.5&&v<=3,
      'sub-color':v=>typeof v==='string'&&/^#[0-9a-fA-F]{6,8}$/.test(v),
      'sub-border-size':v=>Number.isFinite(v)&&v>=0&&v<=6,
      'sub-pos':v=>Number.isFinite(v)&&v>=50&&v<=150,
      'audio-exclusive':v=>v==='yes'||v==='no'||typeof v==='boolean',
      'target-colorspace-hint':v=>['auto','yes','no'].includes(v)
    };
    if(!allowed[action]?.(value))throw Error('Unsupported native playback control.');
    if(action==='mute'&&silent)value=true;
    if(action==='audio-exclusive')value=(value===true||value==='yes')&&!silent?'yes':'no';
    await command(s,['set_property',action,value]);
    s.state[action]=value;publish(s);
    return {ok:true};
  }
  function start(owner,slot,media,options={}){const work=(starts.get(owner)||Promise.resolve()).catch(()=>{}).then(()=>startSession(owner,slot,media,options));starts.set(owner,work);const clear=()=>{if(starts.get(owner)===work)starts.delete(owner);};work.then(clear,clear);return work;}
  return {start,control,stop,state:owner=>{const s=sessions.get(owner);return s&&{session:s.id,state:s.state};},stopPrefix:prefix=>{for(const owner of new Set([...sessions.keys(),...starts.keys()]))if(owner.startsWith(prefix)){cancelled.add(owner);stop(owner);}},close:async()=>{closed=true;await Promise.all([...sessions.keys()].map(owner=>stop(owner)));await Promise.allSettled([...starts.values()]);await Promise.all([...sessions.keys()].map(owner=>stop(owner)));}};
}
module.exports={create,source,args};
