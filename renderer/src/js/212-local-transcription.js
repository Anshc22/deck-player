  DeckStartup.register("transcription", function(){
  (function() {
  // Local-file transcripts use the original file, independent of playback.
  // Full transcripts and resumable jobs live on disk; settings hold only UI preferences.
  const LT={ui:null,target:null,slot:null,info:null,job:null,result:null,jobs:[],variant:'original',limit:200,aiToken:0,aiBusy:false,request:0,setupBusy:false,batch:[],web:null,webJobs:{},webBusy:false,webDismissed:new Set(),selected:new Set(),thumbCache:new Map(),bulkBusy:false};
  const LT_CHAPTERS='Create chapters for every meaningful topic shift across the entire recording, including short discussions and the closing topic. Let the topics determine the number of chapters. Output one chapter per line as "H:MM:SS Title" with original timestamps and no other text.';
  function ltSpeechIssue(model){return /(?:^|\/)muse-spark-1\.3(?:[.-]|$)/i.test(String(model||''));}
  function ltFileForSlot(i){try{const n=typeof i==='number'?i:activeSlot,v=plVideo(n);return v? v._plFile : deckLocalReal(slots[n]?.url)?slots[n].url:null;}catch(_){return null;}}
  // Web videos and streams: audio is fetched by the main process, then transcribed like a file.
  function ltWebForSlot(i){try{const n=typeof i==='number'?i:activeSlot,s=slots[n];if(!s||!/^https?:\/\//i.test(s.url||'')||/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(s.url)||ltFileForSlot(n))return null;let title='';try{title=slotDisplayLabel(n);} catch (_e) { deckDebugCatch('212-local-transcription', _e); }return {url:s.url,title:title||s.label||s.url,slot:n};}catch(_){return null;}}
  function ltSameUrl(a,b){if(!a||!b)return false;if(a===b)return true;try{const x=parseUrl(a),y=parseUrl(b);return !!(x&&y&&x.id&&x.kind===y.kind&&x.id===y.id);}catch(_){return false;}}
  function ltSlotForUrl(url){for(let i=0;i<MAX_SLOTS;i++)if(slots[i]&&ltSameUrl(slots[i].url,url))return i;return -1;}
  function ltSlotMatchesJob(i,job){if(!job)return false;if(job.sourceUrl)return !job.live&&!!slots[i]&&ltSameUrl(slots[i].url,job.sourceUrl);return ltMatchesVideo(plVideo(i),job);}
  // Current playback time of the player showing this job (native or embedded), or null.
  function ltJobTime(job){for(let i=0;i<MAX_SLOTS;i++){if(!ltSlotMatchesJob(i,job))continue;if(!job.sourceUrl)return plVideo(i).currentTime||0;const t=window.__deck25?.chapterPos?.(i);if(t>=0)return t;}return null;}
  // AI chapter notes → [{t,title}] for the slot chapter strip. Tolerates
  // markdown, numbering, ranges and "Title (12:34)" as well as "12:34 Title".
  function ltParseChapters(text){
    const seen=new Set(),out=[];
    for(const raw of String(text||'').split(/\r?\n/)){
      const m=raw.match(/\b(\d{1,2}:\d{2}(?::\d{2})?)\b/);if(!m)continue;let t;try{t=ltTime(m[1]);}catch(_){continue;}
      const title=raw.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g,' ').replace(/[*_`#>\[\]()]/g,' ').replace(/^\s*(?:\d+[.)]\s+)?[-–—•:|.\s]*/,'').replace(/[\s\-–—:|.,]+$/,'').replace(/\s+/g,' ').trim();
      if(!title||!Number.isFinite(t)||seen.has(t))continue;seen.add(t);out.push({t,title:title.slice(0,120)});
    }
    return out.sort((a,b)=>a.t-b.t);
  }
  // Normalize saved chapter times without merging away short topic shifts.
  function ltChapterSpan(job){return job?Math.max(0,(job.to||job.duration||0)-(job.from||0)):0;}
  function ltChaptersOf(result){let best=null;for(const [key,note]of Object.entries(result?.notes||{}))if(key.startsWith('chapters-')&&(!best||(note.at||0)>(best.at||0)))best=note;let list=best?ltParseChapters(best.text):[];if(list.length&&typeof deckChapterEnforceMin==='function'){const job=result.job,end=(job?.to||job?.duration||0);list=deckChapterEnforceMin(list,end);}return list.length>=2?list:[];}
  // Show transcript chapters as the slot's chapter strip (and seek-bar ticks on
  // native players). Real chapters (YouTube, the file's own) always win.
  function ltPaintChapters(job,result){
    const list=ltChaptersOf(result);if(!job||!list.length)return 0;let count=0;
    for(let i=0;i<MAX_SLOTS;i++){
      try{
        if(!ltSlotMatchesJob(i,job))continue;const fr=document.querySelector('.screen-frame[data-slot="'+i+'"]'),cur=fr?.querySelector('.deck-chapters');
        if(!fr||(cur&&!cur.dataset.ai))continue;
        if(!window.__deck25?.chapterStripPaint?.(i,list,true,slots[i]?.parsed?.id||job.id))continue;
        const strip=fr.querySelector('.deck-chapters');if(strip){strip.dataset.lt=job.id;const tag=strip.querySelector('.ai-tag');if(tag)tag.title='Chapters generated from this transcript';}
        const v=plVideo(i);if(v&&!job.sourceUrl&&(!v._chapters?.length||v._ltChapters)&&typeof dmSetChapters==='function'){dmSetChapters(v,list);v._ltChapters=true;}
        count++;
      }catch(e){if(typeof deckWarn==='function')deckWarn('212-local-transcription:chapters',e);}
    }
    return count;
  }
  function ltPathKey(value){let text=String(value||'');try{if(/^(file:|[a-z]:[\\/]|\/)/i.test(text)){const url=/^file:/i.test(text)?text:pathToFileUrl(text);text=fileUrlToPath(window.DeckMediaIdentity?.canonical(url)||url);}} catch (_e) { deckDebugCatch('212-local-transcription', _e); }text=text.replace(/\\/g,'/').replace(/^\/([A-Za-z]:)/,'$1');return isWin?text.toLowerCase():text;}
  function ltMatchesVideo(v,job){return !!v&&!!job&&(ltPathKey(v._plFile)===ltPathKey(job.file)||(v._ltSourceTarget===v._plFile&&v._ltSourceKey===job.sourceKey));}
  const LT_MODEL_KEY='deck_transcription_ai_v1';
  function ltModelPrefs(){try{const value=JSON.parse(localStorage.getItem(LT_MODEL_KEY)||'{}');return {separate:value?.separate===true,provider:typeof value?.provider==='string'?value.provider:'',models:value?.models&&typeof value.models==='object'&&!Array.isArray(value.models)?value.models:{},reason:AI_REASON_LEVELS.includes(value?.reason)?value.reason:''};}catch(_){return {separate:false,provider:'',models:{},reason:''};}}
  function ltProviderConfig(id,model,reason=''){
    const provider=aiProviderById(id);if(!provider)throw Error('Choose a transcription provider.');
    const vault=aiVaultRead(),active=id===aiProviderId(),saved=vault.prov[id]||{};
    let base=String(active?aiBase():saved.base||provider.base||'').trim().replace(/\/+$/,'');
    model=String(model==null?(active?aiModel():saved.model||provider.model||''):model).trim();
    const key=String((active?aiGet('key',''):'')||vault.keys[aiKeyGroup(id)]||'').trim();
    if(!/^https?:\/\//i.test(base)||/YOUR-/.test(base))throw Error('Set up '+provider.name+' in Settings → AI first.');
    if(!model)throw Error('Choose a transcription model, or type its model ID.');
    if(!key&&!provider.noKey&&!aiLocalBase(base))throw Error('Save a key for '+provider.name+' in Settings → AI first.');
    if(aiOpenCodeBase(base)){model=model.replace(/^opencode(?:-go)?\//,'');if(aiFreeModel(model))base=base.replace('/go/v1','/v1');}
    const auth=aiAuth(base,key),formats=jGet('deck_ai_format',{}),format=formats[base+'|'+model]||(aiOpenCodeBase(base)&&/^(?:muse-spark-|gpt-|grok-)/.test(model)?'responses':'chat');
    return {provider:id,base,model,key:auth.key,headers:{...auth.headers,...(aiOpenCodeBase(base)?{'x-opencode-session':aiSessionId()}:{})},format:format==='responses'?'responses':'chat',reason};
  }
  function ltConfig(){
    const prefs=ltModelPrefs();if(prefs.separate)return ltProviderConfig(prefs.provider||aiProviderId(),prefs.models[prefs.provider||aiProviderId()],prefs.reason);
    if(!aiModelConfigured()||!aiKey())throw Error('Choose a model and save its key in Settings → AI, or choose a separate transcription model.');
    const base=aiRequestBase(),auth=aiRequestAuth(base,aiKey());return {provider:aiProviderId(),base,model:aiModel(),key:auth.key,headers:auth.headers,format:aiFormatGet()==='responses'?'responses':'chat',reason:typeof aiReasonEffort==='function'?aiReasonEffort():''};
  }
  function ltResumeConfig(job){
    const config=ltProviderConfig(job.provider,job.model,job.reason||'');
    if(new URL(config.base).origin!==new URL(job.base).origin)throw Error(job.name+' used a different endpoint. Restore its saved provider connection in Settings before resuming.');
    return {...config,base:job.base,format:job.format||config.format};
  }
  function ltSaveModelChoice(){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,prefs=ltModelPrefs();prefs.separate=ui.querySelector('#ltModelMode').value==='separate';prefs.provider=ui.querySelector('#ltProvider').value;prefs.models[prefs.provider]=ui.querySelector('#ltModel').value.trim();prefs.reason=ui.querySelector('#ltReason').value;
    localStorage.setItem(LT_MODEL_KEY,JSON.stringify(prefs));LT.capability=null;LT.modelRequest=(LT.modelRequest||0)+1;ui.querySelector('#ltModelsLoad').disabled=false;ltUpdateStatus();
  }
  function ltPaintModelChoice(load=false){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,prefs=ltModelPrefs(),id=prefs.provider||aiProviderId(),provider=aiProviderById(id),saved=aiVaultRead().prov[id]||{};
    if(load){ui.querySelector('#ltModelMode').value=prefs.separate?'separate':'settings';ui.querySelector('#ltProvider').value=provider?id:'custom';ui.querySelector('#ltModel').value=prefs.models[id]??(id===aiProviderId()?aiModel():saved.model||provider?.model||'');ui.querySelector('#ltReason').value=prefs.reason;ui.querySelector('#ltModels').replaceChildren();}
    ui.querySelector('#ltAiConfig').hidden=ui.querySelector('#ltEngine').value==='offline';ui.querySelector('#ltModelSeparate').hidden=!prefs.separate;
    const tag=ui.querySelector('#ltModelAudioTag'),tagRequest=LT.modelTagRequest=(LT.modelTagRequest||0)+1;tag.hidden=true;
    try{const config=ltConfig();ui.querySelector('#ltModelStatus').textContent=(aiProviderById(config.provider)?.name||config.provider)+' · '+config.model+(prefs.separate?' · transcription only':' · follows Settings');aiAudioModelTags(config.provider,[config.model]).then(tags=>{if(LT.ui!==ui||!ui.isConnected||LT.modelTagRequest!==tagRequest)return;tag.textContent=aiAudioModelLabel(tags.get(config.model));tag.dataset.audio=tags.get(config.model)||'unknown';tag.title='Audio input support from the model catalog. Use Test AI audio support to verify direct audio transcription.';tag.hidden=false;});}catch(e){ui.querySelector('#ltModelStatus').textContent=e.message;}
  }
  async function ltLoadModels(){
    const ui=LT.ui,request=LT.modelRequest=(LT.modelRequest||0)+1;let config;
    try{
      const prefs=ltModelPrefs(),id=prefs.provider||aiProviderId(),provider=aiProviderById(id),vault=aiVaultRead(),base=String(id===aiProviderId()?aiBase():vault.prov[id]?.base||provider?.base||'').replace(/\/+$/,''),key=String((id===aiProviderId()?aiGet('key',''):'')||vault.keys[aiKeyGroup(id)]||'');
      if(!/^https?:\/\//i.test(base)||/YOUR-/.test(base))throw Error('Set up this provider in Settings → AI first.');
      if(!key&&!provider?.noKey&&!aiLocalBase(base)&&!aiOpenCodeBase(base))throw Error('Save this provider’s key in Settings → AI first.');
      config={provider:id,base};ui.querySelector('#ltModelsLoad').disabled=true;ui.querySelector('#ltModelStatus').textContent='Loading models…';
      const auth=aiAuth(base,aiOpenCodeBase(base)?'':key),url=aiProtocol(base)==='anthropic'?base+'/models?limit=1000':provider?.modelsUrl&&base===provider.base?provider.modelsUrl:base+'/models';
      const [response,free]=await Promise.all([aiHttp(url,auth.key,null,auth.headers),aiOpenCodeBase(base)&&base.includes('/go/v1')?aiHttp(base.replace('/go/v1','/v1')+'/models',''):Promise.resolve(null)]);
      if(LT.ui!==ui||!ui.isConnected||request!==LT.modelRequest)return;
      let models=response.ok?aiListedModels(response.json):[];if(free?.ok)models=models.concat(aiListedModels(free.json).filter(aiFreeModel));
      if(!models.length&&provider?.models?.length&&(response.ok||[404,405].includes(response.status)))models=provider.models;
      if(!models.length)throw Error(response.ok?'No models were listed. You can type a model ID.':'Could not load models. Check the saved provider connection, or type a model ID.');
      models=[...new Set(models)].filter(m=>!/(^|[-_/.])(embed|embedding|tts|image|rerank|moderation)([-_/.]|$)/i.test(m)&&!aiStructuredModel(m)).sort((a,b)=>a.localeCompare(b));
      const tags=await aiAudioModelTags(id,models);if(LT.ui!==ui||!ui.isConnected||request!==LT.modelRequest)return;const list=ui.querySelector('#ltModels');list.replaceChildren();for(const model of models){const option=document.createElement('option');option.value=model;option.label=aiAudioModelLabel(tags.get(model));option.textContent=option.label;list.appendChild(option);}
      ui.querySelector('#ltModelStatus').textContent=models.length+' models loaded and labeled by audio input support. Online translation only requires text support.';
    }catch(e){if(LT.ui===ui&&request===LT.modelRequest)ui.querySelector('#ltModelStatus').textContent=e.message;}
    finally{if(LT.ui===ui&&request===LT.modelRequest)ui.querySelector('#ltModelsLoad').disabled=false;}
  }
  async function ltCall(action,params){if(!window.deck?.transcription)throw Error('Restart Deck to use file transcription.');const result=await window.deck.transcription({action,...params});if(!result?.ok&&!result?.canceled)throw Error(result?.error||'Transcription request failed.');return result;}
  function ltMessage(text,error){const el=LT.ui?.querySelector('#ltMessage');if(el){el.textContent=text||'';el.classList.toggle('lt-error',!!error);}else if(error)errorLine.textContent=String(text);}
  function ltHtml(){return '<div class="lt-head"><div><h2 id="ltHeading">Transcripts</h2><p>Local files, web videos and live streams — transcribed in the background. Playback can stay paused.</p></div><div class="lt-head-actions"><button type="button" id="ltPick">Add files</button><button type="button" id="ltExportAll" hidden>Export all</button><button type="button" id="ltClose" data-modal-x aria-label="Close transcripts">×</button></div></div>'+
    '<div class="lt-workspace"><aside class="lt-sidebar" aria-label="Transcription jobs"><div class="lt-sidebar-head"><b>Files &amp; jobs</b><span id="ltJobCount"></span></div>'+
    '<div class="lt-bulk"><label class="lt-select-all"><input id="ltSelectAll" type="checkbox"> Select all <span id="ltSelectedCount"></span></label><details id="ltBulkTools" class="deck-controls-details" hidden><summary>Selected files</summary><div class="deck-controls-body"><select id="ltBulkAction" aria-label="Action for selected jobs"><option value="pause">Pause</option><option value="resume">Resume / retry</option><option value="cancel">Cancel</option><option value="priority-high">High priority</option><option value="priority-normal">Normal priority</option><option value="priority-low">Low priority</option><option value="remove">Remove</option></select><button type="button" id="ltBulkApply">Apply</button><button type="button" id="ltUseSelected">Use selected files</button><button type="button" id="ltExportSelected">Export selected</button></div></details></div><div id="ltJobs" tabindex="0" aria-label="Saved transcription jobs"></div></aside>'+
    '<section class="lt-main"><h3 id="ltFileName">Choose an audio or video file</h3><p id="ltFileDetail" class="hint">Add files, or right-click a slot to transcribe its file, web video or live stream.</p>'+
    '<div id="ltWeb" class="lt-web" hidden><p id="ltWebDetail" class="hint"></p><div class="lt-options"><label>If it is live, record<span class="lt-web-minutes"><input type="number" id="ltWebMinutes" min="1" max="240" value="10" aria-label="Live recording length in minutes"> min</span></label><button type="button" id="ltWebFetch" hidden>Download again</button><button type="button" id="ltWebStop" hidden>Stop</button><button type="button" id="ltWebInstall" hidden>Install yt-dlp</button></div></div>'+
    '<div id="ltVideoPreview" class="lt-video-preview" aria-label="Video screenshots" hidden></div><details id="ltBatch" class="lt-batch" hidden><summary id="ltBatchSummary"></summary><p class="hint">The settings below apply to every file. The same numbered audio track is used in each file.</p><div id="ltBatchFiles"></div></details>'+
    '<div class="lt-options"><label>Process with<select id="ltEngine"><option value="hybrid">Online translation (local speech)</option><option value="ai">Online audio (audio uploaded)</option><option value="offline">Offline · audio stays on this device</option></select></label>'+
    '</div><details id="ltOptions" class="deck-controls-details lt-options-panel"><summary><span>Transcription options</span><small id="ltOptionsHint"></small></summary><div class="deck-controls-body"><div class="lt-options"><label>Speech language<input type="text" id="ltLanguage" list="ltLanguages" value="auto" placeholder="auto, en, hi, ja…"><datalist id="ltLanguages"><option value="auto">Detect automatically</option><option value="en">English</option><option value="hi">Hindi</option><option value="es">Spanish</option><option value="fr">French</option><option value="de">German</option><option value="ja">Japanese</option><option value="ko">Korean</option><option value="zh">Chinese</option><option value="ar">Arabic</option></datalist></label>'+
    '<label>Audio track<select id="ltTrack"><option value="">First audio track</option></select></label><label title="Higher priority jobs start first when a processing slot is available. Running jobs finish their current work.">Priority<select id="ltPriority"><option value="1">High</option><option value="0" selected>Normal</option><option value="-1">Low</option></select></label></div>'+
    '<div id="ltAiConfig" class="lt-ai-config" hidden><label class="lt-model-mode">AI model for transcription<select id="ltModelMode"><option value="settings">Use model from Settings</option><option value="separate">Choose separately</option></select></label><div id="ltModelSeparate" hidden><div class="lt-options"><label>Provider<select id="ltProvider"></select></label><label>Model<input id="ltModel" type="text" list="ltModels" autocomplete="off" spellcheck="false" placeholder="Choose or type a model ID…"><datalist id="ltModels"></datalist></label><button type="button" id="ltModelsLoad">Load models</button><label>Reasoning<select id="ltReason"><option value="">Model default</option><option value="none">None</option><option value="minimal">Minimal</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="xhigh">Extra high</option></select></label></div><p class="hint">Uses connections and keys saved in Settings → AI. This choice applies to transcription; summaries and other AI tools use Settings.</p></div><p id="ltModelStatus" class="hint" role="status"></p><span id="ltModelAudioTag" class="lt-audio-tag" role="status" hidden></span></div>'+
    '<details class="lt-range"><summary>Transcribe a time range</summary><div class="lt-options"><label>Start<input type="text" id="ltFrom" value="0:00" placeholder="0:00"></label><label>End<input type="text" id="ltTo" placeholder="End of file"></label><button type="button" id="ltFromHere">Start at playhead</button></div></details>'+
    '<label class="lt-autochap"><input type="checkbox" id="ltTranslate" checked> Auto-translate speech to English</label>'+
    '<label class="lt-autochap" title="When the transcript is ready, your configured AI model reads its text and adds chapters to the player"><input type="checkbox" id="ltAutoChap"> Add AI chapters when done</label></div></details>'+
    '<div class="lt-engine-detail"><span id="ltCapability"></span><button type="button" id="ltCheckAudio">Test AI audio support</button><button type="button" id="ltSetup" hidden>Set up Offline (~148 MB)</button><button type="button" id="ltFfmpeg" hidden>Locate FFmpeg</button></div>'+
    '<div class="lt-job-actions"><button type="button" class="primary" id="ltStart" disabled>Transcribe</button><button type="button" id="ltPause" hidden>Pause</button><button type="button" id="ltResume" hidden>Resume</button><details class="deck-controls-details lt-job-menu"><summary>Job actions</summary><div class="deck-controls-body"><button type="button" id="ltCancel" hidden>Cancel job</button><button type="button" id="ltRepair" hidden>Rebuild subtitles offline</button><button type="button" id="ltRemove" hidden>Remove saved transcript</button></div></details></div>'+
    '<div id="ltStatus" role="status" aria-live="polite"></div><progress id="ltProgress" max="100" value="0" aria-label="Transcription progress" hidden></progress><p id="ltMessage" role="status"></p>'+
    '<div class="lt-result-tools"><label class="lt-search"><span class="sr-only">Search transcript</span><input type="search" id="ltSearch" placeholder="Search the full transcript…"></label><button type="button" id="ltQualityReview" aria-pressed="false">Quality review</button></div><p id="ltReviewSummary" class="hint" role="status" hidden></p>'+
    '<div class="lt-result-actions"><button type="button" id="ltCaptions" disabled>Show subtitles</button><details class="deck-controls-details lt-transcript-actions"><summary>Transcript actions</summary><div class="deck-controls-body"><select id="ltVariant" aria-label="Transcript version"><option value="original">Original transcript</option></select><label class="lt-follow"><input type="checkbox" id="ltFollow" checked> Follow playback</label><button type="button" id="ltCopy" disabled>Copy text</button><select id="ltExportFormat" aria-label="Export format"><option value="srt">SRT subtitles</option><option value="vtt">VTT subtitles</option><option value="txt">Plain text</option></select><button type="button" id="ltExport" disabled>Export</button></div></details><span id="ltLineCount"></span></div>'+
    '<div id="ltLines" class="lt-lines" aria-label="Timestamped transcript"><p class="ms-empty">The transcript will appear here. You can close this view while it runs.</p></div><button type="button" id="ltMore" hidden>Show more lines</button>'+
    '<details class="lt-ai-tools"><summary>AI tools · summaries, translation &amp; questions</summary><div class="lt-ai-actions"><button type="button" data-lt-ai="summary">Summarize</button><button type="button" data-lt-ai="chapters">Chapters</button><button type="button" data-lt-ai="clean">Clean punctuation</button><label>Translate to<input type="text" id="ltTranslateLanguage" value="English" aria-label="Translation language"></label><button type="button" data-lt-ai="translate">Translate</button></div><form id="ltAskForm"><input type="text" id="ltQuestion" placeholder="Ask about this recording…" aria-label="Question about the recording" required><button type="submit">Ask AI</button></form><div class="lt-ai-output-head"><select id="ltSavedNotes" aria-label="Saved AI notes"><option value="">Saved AI notes</option></select><button type="button" id="ltAiCancel" hidden>Stop AI task</button></div><p id="ltAiStatus" role="status"></p><div id="ltAiOutput" class="lt-ai-output"></div></details></section></div>';}
  function ltBuild(){
    LT.aiToken++;LT.aiBusy=false;LT.request++;LT.thumbObserver?.disconnect();LT.ui?.remove();LT.ui=msModal('ltModal',ltHtml(),'lt-modal');const ui=LT.ui;
    ui.querySelector('.modal').setAttribute('role','dialog');ui.querySelector('.modal').setAttribute('aria-modal','true');ui.querySelector('.modal').setAttribute('aria-labelledby','ltHeading');
    ui.querySelector('#ltEngine').value=localStorage.getItem('deck_transcription_engine')||(aiModelConfigured()&&aiKey()?'ai':'offline');
    const providerSelect=ui.querySelector('#ltProvider');for(const p of AI_PROVIDERS){const option=document.createElement('option');option.value=p.id;option.textContent=p.name;providerSelect.appendChild(option);}
    ui.querySelector('#ltTranslate').checked=localStorage.getItem('deck_transcription_translate')!=='0';
    ui.querySelector('#ltTranslate').onchange=e=>{localStorage.setItem('deck_transcription_translate',e.target.checked?'1':'0');ltUpdateStatus();};ui.querySelector('#ltLanguage').addEventListener('input',()=>ltUpdateStatus());
    ltPaintModelChoice(true);try{if(ui.querySelector('#ltEngine').value==='ai'&&ltSpeechIssue(ltConfig().model))ui.querySelector('#ltEngine').value='hybrid';} catch (_e) { deckDebugCatch('212-local-transcription', _e); }
    ui.querySelector('#ltLanguage').value=localStorage.getItem('deck_transcription_language')||'auto';
    ui.querySelector('#ltClose').onclick=()=>{LT.aiToken++;LT.thumbObserver?.disconnect();ui.remove();};ui.querySelector('#ltPick').onclick=()=>ltPick();
    ui.querySelector('#ltPriority').value=localStorage.getItem('deck_transcription_priority')||'0';
    ui.querySelector('#ltPriority').onchange=async e=>{const priority=Number(e.target.value);localStorage.setItem('deck_transcription_priority',String(priority));if(LT.job)try{await ltCall('priority',{id:LT.job.id,priority});await ltRefreshJobs();}catch(error){ltMessage(error.message,true);}};
    ui.querySelector('#ltSelectAll').onchange=e=>{LT.selected=new Set(e.target.checked?LT.jobs.map(j=>j.id):[]);ltPaintJobs();};
    ui.querySelector('#ltBulkApply').onclick=()=>ltBulk();ui.querySelector('#ltBulkAction').onchange=()=>ltSelectionState();
    ui.querySelector('#ltUseSelected').onclick=async()=>{const files=[...new Set(LT.jobs.filter(j=>LT.selected.has(j.id)).map(j=>j.file))];if(files.length){LT.batch=files;LT.web=null;await ltLoadTarget(files[0]);}};
    ui.querySelector('#ltExportAll').onclick=()=>ltExportMany(false);ui.querySelector('#ltExportSelected').onclick=()=>ltExportMany(true);
    ui.querySelector('#ltStart').onclick=()=>{if(LT.web&&!LT.info)return ltWebFetch();return ltStart();};ui.querySelector('#ltPause').onclick=()=>ltControl('pause');ui.querySelector('#ltCancel').onclick=()=>ltControl('cancel');ui.querySelector('#ltResume').onclick=()=>ltControl('resume');
    ui.querySelector('#ltRepair').onclick=()=>{if(!LT.job||!LT.info)return;LT.batch=[LT.target];ui.querySelector('#ltEngine').value='offline';ui.querySelector('#ltLanguage').value=LT.job.language==='auto'?(LT.job.detectedLanguage==='und'?'auto':LT.job.detectedLanguage||'auto'):LT.job.language;LT.showNext=true;ltPaintBatch();ltEngineDetail();ltStart();};
    ui.querySelector('#ltEngine').onchange=()=>{localStorage.setItem('deck_transcription_engine',ui.querySelector('#ltEngine').value);ltPaintModelChoice();ltEngineDetail();};
    ui.querySelector('#ltModelMode').onchange=()=>{ltSaveModelChoice();ltPaintModelChoice();ltEngineDetail();};
    ui.querySelector('#ltProvider').onchange=()=>{const prefs=ltModelPrefs();prefs.provider=providerSelect.value;localStorage.setItem(LT_MODEL_KEY,JSON.stringify(prefs));LT.modelRequest=(LT.modelRequest||0)+1;ui.querySelector('#ltModelsLoad').disabled=false;LT.capability=null;ltPaintModelChoice(true);ltEngineDetail();};
    ui.querySelector('#ltModel').oninput=()=>{ltSaveModelChoice();ltPaintModelChoice();clearTimeout(LT.modelTimer);LT.modelTimer=setTimeout(()=>{if(LT.ui===ui&&ui.isConnected)ltEngineDetail();},450);};
    ui.querySelector('#ltReason').onchange=()=>{ltSaveModelChoice();ltPaintModelChoice();ltEngineDetail();};ui.querySelector('#ltModelsLoad').onclick=()=>ltLoadModels();
    ui.querySelector('#ltFromHere').onclick=()=>{if(LT.job?.sourceUrl||LT.web){const t=LT.job?ltJobTime(LT.job):window.__deck25?.chapterPos?.(LT.web.slot);if(t!=null&&t>=0)ui.querySelector('#ltFrom').value=fmtTime(t);else ltMessage('Play this video in a slot to use its playhead.',true);return;}const file=ltPathKey(LT.info?.file||LT.target),v=Array.from({length:MAX_SLOTS},(_,i)=>plVideo(i)).find(player=>player&&ltPathKey(player._plFile)===file);if(v)ui.querySelector('#ltFrom').value=fmtTime(v.currentTime||0);else ltMessage('Open this file in a player to use its playhead.',true);};
    const autoChap=ui.querySelector('#ltAutoChap'),savedAutoChap=localStorage.getItem('deck_transcription_autochap');autoChap.checked=savedAutoChap==null?!!(aiModelConfigured()&&aiKey()):savedAutoChap==='1';autoChap.onchange=()=>localStorage.setItem('deck_transcription_autochap',autoChap.checked?'1':'0');
    ui.querySelector('#ltWebFetch').onclick=()=>ltWebFetch(true);ui.querySelector('#ltWebStop').onclick=()=>ltCall('web-cancel').catch(()=>{});
    ui.querySelector('#ltWebInstall').onclick=async()=>{const b=ui.querySelector('#ltWebInstall');b.disabled=true;ltMessage('Setting up the video helper and JavaScript runtime…');try{const r=await window.deck.ytdlpInstall();if(!r?.ok||!r?.installed)throw Error(r?.error||'The video helper could not be set up. Retry when connected.');if(!ui.isConnected||LT.ui!==ui)return;b.hidden=true;ltMessage('Video helper ready. Retrying…');ltWebFetch();}catch(e){if(ui.isConnected&&LT.ui===ui)ltMessage(e.message,true);}finally{b.disabled=false;}};
    ui.querySelector('#ltCheckAudio').onclick=()=>ltCheckAudio();ui.querySelector('#ltSetup').onclick=()=>ltSetup();
    ui.querySelector('#ltFfmpeg').onclick=async()=>{try{const r=await ltCall('choose-ffmpeg');if(r.ok){LT.tools=r.tools;if(LT.target)await ltLoadTarget(LT.target);else ltEngineDetail();}}catch(e){ltMessage(e.message,true);}};
    ui.querySelector('#ltSearch').oninput=()=>{LT.limit=200;ltPaintLines();};ui.querySelector('#ltMore').onclick=()=>{LT.limit+=200;ltPaintLines();};
    ui.querySelector('#ltQualityReview').onclick=()=>{LT.qualityOnly=!LT.qualityOnly;LT.limit=200;ltPaintLines();};
    ui.querySelector('#ltVariant').onchange=()=>{LT.variant=ui.querySelector('#ltVariant').value;ltPaintLines();};
    ui.querySelector('#ltCopy').onclick=async()=>{try{await navigator.clipboard.writeText(ltCues().map(s=>fmtTime(s.t)+' '+s.text).join('\n'));ltMessage('Transcript copied.');}catch(e){ltMessage('Could not copy. Use Export to save a text file.',true);}};
    ui.querySelector('#ltCaptions').onclick=async()=>{if(LT.result&&LT.job){localStorage.setItem('deck_transcript_show_'+LT.job.id,'1');localStorage.setItem('deck_transcript_variant_'+LT.job.id,LT.variant);const n=await ltAttach(LT.job,LT.result,true,LT.variant);ltMessage(n?'Subtitles shown in the matching player.':'Open this file in a player; its subtitles will load automatically.');}};
    ui.querySelector('#ltExport').onclick=async()=>{try{const r=await ltCall('export',{id:LT.job.id,format:ui.querySelector('#ltExportFormat').value,variant:LT.variant});if(r.ok)ltMessage('Saved '+r.path);}catch(e){ltMessage(e.message,true);}};
    ui.querySelector('#ltRemove').onclick=()=>LT.job&&ltRemoveJobs([LT.job.id]);
    ui.querySelector('#ltLines').onclick=e=>{const b=e.target.closest('[data-lt-cue]');if(b)ltSeek(Number(b.dataset.ltCue));};
    ui.querySelectorAll('[data-lt-ai]').forEach(b=>b.onclick=()=>ltAi(b.dataset.ltAi));
    ui.querySelector('#ltAskForm').onsubmit=e=>{e.preventDefault();ltAi('ask');};ui.querySelector('#ltAiCancel').onclick=()=>{LT.aiToken++;LT.aiBusy=false;ui.querySelector('#ltAiCancel').hidden=true;ui.querySelector('#ltAiStatus').textContent='Stopped. The current request will finish in the background.';ltUpdateStatus();};
    ui.querySelector('#ltSavedNotes').onchange=e=>{const note=LT.result?.notes?.[e.target.value];if(note)ltPaintNote(note.text);};
    ui.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();ui.querySelector('#ltSearch').focus();}if(e.key==='Escape')LT.aiToken++;e.stopPropagation();});
    ltRefreshJobs();ltEngineDetail();ltUpdateStatus();setTimeout(()=>ui.querySelector('#ltPick')?.focus(),30);return ui;
  }
  async function ltOpen(target,i){
    LT.target=target||null;LT.slot=typeof i==='number'?i:null;LT.info=null;LT.job=null;LT.result=null;LT.variant='original';LT.limit=200;LT.batch=target?[target]:[];LT.web=null;LT.selected.clear();ltBuild();
    if(target)await ltLoadTarget(target);return true;
  }
  // Transcribe a web video or stream playing in slot i. A previously fetched
  // video reopens its saved audio and transcript; otherwise one click fetches it.
  async function ltOpenWeb(i){
    const web=ltWebForSlot(i);if(!web)return false;await ltOpen(null,web.slot);LT.web=web;const ui=LT.ui;
    ui.querySelector('#ltWeb').hidden=false;ltUpdateStatus();ui.querySelector('#ltFileName').textContent=web.title;
    ui.querySelector('#ltWebDetail').textContent='Web video · '+(()=>{try{return new URL(web.url).hostname.replace(/^www\./,'');}catch(_){return 'web';}})()+' · its audio is downloaded with yt-dlp, then transcribed. Live streams record the next few minutes from now.';
    ui.querySelector('#ltFileDetail').textContent='';
    try{const r=await ltCall('web-find',{url:web.url});if(r.file&&LT.web===web&&LT.ui===ui){LT.batch=[r.file];await ltLoadTarget(r.file);}} catch (_e) { deckDebugCatch('212-local-transcription', _e); }
    return true;
  }
  async function ltWebFetch(force=false){
    const ui=LT.ui,web=LT.web;if(!web||!ui?.isConnected||LT.webBusy)return;const minutes=Math.max(1,Math.min(240,Number(ui.querySelector('#ltWebMinutes').value)||10));
    LT.webBusy=true;LT.webDismissed.delete(web.url);ui.querySelector('#ltWebInstall').hidden=true;
    const fetchEntry={url:web.url,title:web.title,phase:'Reading the page…',percent:0,state:'running',at:Date.now()};LT.webJobs[web.url]=fetchEntry;
    ltPaintJobs();ltUpdateStatus();ltMessage('Reading the page…');
    try{
      const r=await window.deck.transcription({action:'web-fetch',url:web.url,title:web.title,seconds:minutes*60,force});
      if(LT.webDismissed.has(web.url))return;
      if(r?.missing||r?.repairable){const entry=LT.webJobs[web.url]||{};LT.webJobs[web.url]={...entry,state:'failed',phase:r.error};if(LT.ui===ui){const repair=ui.querySelector('#ltWebInstall');repair.hidden=false;repair.textContent=r.missing?'Set up video helper':'Repair video helper';ltMessage(r.error,true);}return;}
      if(r?.canceled){LT.webJobs[web.url]={url:web.url,title:web.title,phase:'Stopped',state:'stopped',at:Date.now()};if(LT.ui===ui)ltMessage('Stopped. Nothing was transcribed.');return;}
      if(!r?.ok)throw Error(r?.error||'Could not get the audio.');
      delete LT.webJobs[web.url];
      if(LT.web!==web||LT.ui!==ui){ltRefreshJobs();return;}
      LT.batch=[r.file];await ltLoadTarget(r.file);if(LT.web!==web||LT.ui!==ui){ltRefreshJobs();return;}
      if(r.live)ltMessage('Recorded '+(LT.info?.duration?fmtTime(LT.info.duration):'audio')+' of the live stream. Times count from when recording started.');
      if(LT.info&&!(LT.job&&LT.job.state==='complete'&&r.cached))await ltStart();
    }catch(e){if(!LT.webDismissed.has(web.url)){const entry=LT.webJobs[web.url]||{url:web.url,title:web.title};LT.webJobs[web.url]={...entry,url:web.url,title:web.title,phase:String(e?.message||e).slice(0,200),state:'failed',at:Date.now()};if(LT.ui===ui)ltMessage(e.message,true);}}
    finally{LT.webBusy=false;if(ui.isConnected)ltUpdateStatus();ltPaintJobs();ltRefreshJobs();}
  }
  async function ltLoadTarget(target,jobId){
    const request=++LT.request;LT.aiToken++;LT.aiBusy=false;LT.target=target;LT.info=null;LT.job=null;LT.result=null;LT.variant='original';LT.limit=200;
    LT.ui.querySelector('#ltAiCancel').hidden=true;LT.ui.querySelector('#ltAiStatus').textContent='';LT.ui.querySelector('#ltAiOutput').textContent='';LT.ui.querySelector('#ltSearch').value='';LT.ui.querySelector('#ltVideoPreview').replaceChildren();LT.ui.querySelector('#ltVideoPreview').hidden=true;ltPaintResult();ltMessage('Reading file…');
    try{
      const [info,found]=await Promise.all([ltCall('info',{target}).catch(e=>({error:e.message})),jobId?ltCall('read',{id:jobId}):ltCall('lookup',{target}).catch(()=>({job:null}))]);
      if(request!==LT.request||!LT.ui?.isConnected)return;
      LT.info=info.info||null;LT.tools=info.tools||LT.tools;LT.job=found.job||null;
      LT.ui.querySelector('#ltFileName').textContent=LT.info?.name||LT.job?.name||String(target).split(/[\\/]/).pop();
      LT.ui.querySelector('#ltFileDetail').textContent=LT.info?fmtTime(LT.info.duration)+' · '+LT.info.audio.length+' audio track'+(LT.info.audio.length===1?'':'s')+(LT.batch.length>1?' · '+LT.batch.length+' files share the settings below.':''):info.error||'';
      const track=LT.ui.querySelector('#ltTrack');track.replaceChildren();
      (LT.info?.audio||[]).forEach((a,n)=>{const option=document.createElement('option');option.value=String(a.index);option.textContent='Track '+(n+1)+' · '+([a.title,a.language,a.codec].filter(Boolean).join(' · '));track.appendChild(option);});
      if(LT.job&&LT.info?.audio.some(a=>a.index===LT.job.track))track.value=String(LT.job.track);
      else {const player=plVideo(typeof LT.slot==='number'?LT.slot:activeSlot);if(player&&LT.info&&ltPathKey(player._plFile)===ltPathKey(LT.info.file)){const chosen=LT.info.audio[player._plTrack||0];if(chosen)track.value=String(chosen.index);}}
      LT.ui.querySelector('#ltFrom').value=LT.job?fmtTime(LT.job.from):'0:00';LT.ui.querySelector('#ltTo').value=LT.job&&LT.job.to<LT.job.duration?fmtTime(LT.job.to):'';
      if(LT.job)LT.ui.querySelector('#ltPriority').value=String(LT.job.priority||0);
      ltPaintBatch();ltPaintVideo(target,LT.info?.key||LT.job?.sourceKey,request);
      if(LT.job)await ltReadResult(LT.job.id);else ltPaintResult();if(request!==LT.request)return;ltPaintJobs();ltUpdateStatus();ltEngineDetail();ltMessage(info.error||'',!!info.error);
    }catch(e){if(request===LT.request)ltMessage(e.message,true);}
  }
  async function ltPick(){const ui=LT.ui;try{const picked=await window.deck.mediaPick();if(!picked?.ok||!picked.files?.length||LT.ui!==ui||!ui.isConnected)return;LT.batch=[...new Set(picked.files)];LT.web=null;await ltLoadTarget(LT.batch[0]);}catch(e){ltMessage(e.message,true);}}
  async function ltRefreshJobs(){
    if(LT.refreshing)return;LT.refreshing=true;const request=LT.request;
    try{const r=await ltCall('list');LT.jobs=Array.isArray(r.jobs)?r.jobs:[];
      if(request===LT.request&&LT.job){const fresh=LT.jobs.find(job=>job.id===LT.job.id);
        if(fresh&&Number(fresh.updatedAt||0)>=Number(LT.job.updatedAt||0)){const changed=fresh.state!==LT.job.state;LT.job=fresh;ltUpdateStatus();if(changed&&fresh.state==='complete')await ltReadResult(fresh.id);}}
      ltPaintJobs();
    }catch(e){if(request===LT.request)ltMessage(e.message,true);}finally{LT.refreshing=false;}
  }
  // Waiting and preparation are distinct from speech recognition.
  function ltJobStatusText(job){if(!job)return '';if(job.state==='complete')return 'Done · '+job.segments+' line'+(job.segments===1?'':'s');if(job.state==='paused')return 'Stopped · '+Math.floor(job.progress||0)+'%';if(job.state==='canceled')return 'Cancelled · '+Math.floor(job.progress||0)+'%';if(job.state==='failed')return 'Needs attention';if(job.state==='queued')return 'Queued';if(job.state==='preparing')return 'Preparing audio';return 'In progress · '+Math.floor(job.progress||0)+'%';}
  function ltJobStatusKey(job){return job.state==='complete'?'done':job.state==='paused'?'stopped':job.state==='canceled'?'cancelled':job.state==='failed'?'failed':job.state==='queued'?'queued':job.state==='preparing'?'preparing':'work';}
  function ltWebStatusText(entry){if(entry.state==='stopped')return 'Stopped — the audio was not saved';if(entry.state==='failed')return 'Needs attention · '+entry.phase;return entry.phase+(entry.percent>0&&!/Recording/.test(entry.phase)?' · '+Math.floor(entry.percent)+'%':'');}
  function ltSelectionState(){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,jobs=LT.jobs.filter(j=>LT.selected.has(j.id)),all=ui.querySelector('#ltSelectAll'),op=ui.querySelector('#ltBulkAction').value;
    all.checked=!!LT.jobs.length&&jobs.length===LT.jobs.length;all.indeterminate=jobs.length>0&&!all.checked;all.disabled=!LT.jobs.length||LT.bulkBusy;ui.querySelector('#ltBulkTools').hidden=jobs.length===0;
    ui.querySelector('#ltSelectedCount').textContent=jobs.length?'('+jobs.length+')':'';
    const eligible=jobs.some(j=>op==='pause'||op==='cancel'?['queued','preparing','transcribing'].includes(j.state):op==='resume'?['paused','canceled','failed'].includes(j.state):true);
    ui.querySelector('#ltBulkApply').disabled=LT.bulkBusy||!eligible;ui.querySelector('#ltUseSelected').disabled=LT.bulkBusy||!jobs.length;
    ui.querySelector('#ltExportSelected').disabled=LT.bulkBusy||!jobs.some(j=>j.state==='complete'&&j.segments>0);
    const exportAll=ui.querySelector('#ltExportAll');exportAll.hidden=LT.jobs.length<2;exportAll.disabled=LT.bulkBusy||!LT.jobs.some(j=>j.state==='complete'&&j.segments>0);
  }
  async function ltAfterRemoval(ids){
    ids.forEach(id=>{LT.selected.delete(id);localStorage.removeItem('deck_transcript_autochap_'+id);localStorage.removeItem('deck_transcript_show_'+id);localStorage.removeItem('deck_transcript_show_pending_'+id);localStorage.removeItem('deck_transcript_variant_'+id);});
    if(ids.includes(LT.job?.id)){LT.aiToken++;LT.aiBusy=false;LT.job=null;LT.result=null;LT.ui?.querySelector('#ltAiOutput')?.replaceChildren();ltPaintResult();}
    await ltRefreshJobs();
  }
  async function ltRemoveJobs(ids){
    if(LT.bulkBusy||!ids.length)return;
    if(!await deckConfirm('Remove '+ids.length+' transcription'+(ids.length===1?'?':'s?'),'This stops selected jobs and removes their saved transcripts and AI notes. Your original files and exported subtitles stay in place.','Remove'))return;
    await ltBulk('remove',ids);
  }
  async function ltBulk(operation,ids){
    if(LT.bulkBusy)return;const ui=LT.ui,op=operation||ui.querySelector('#ltBulkAction').value;
    ids=ids||LT.jobs.filter(j=>LT.selected.has(j.id)&&(op==='pause'||op==='cancel'?['queued','preparing','transcribing'].includes(j.state):op==='resume'?['paused','canceled','failed'].includes(j.state):true)).map(j=>j.id);
    if(!ids.length)return;if(op==='remove'&&!operation)return ltRemoveJobs(ids);
    LT.bulkBusy=true;ltSelectionState();
    try{const configs={},unavailable=[];if(op==='resume')for(const job of LT.jobs.filter(j=>ids.includes(j.id)&&j.engine!=='offline'))try{configs[job.id]=ltResumeConfig(job);}catch(e){unavailable.push({id:job.id,name:job.name,error:e.message});}
      const blocked=new Set(unavailable.map(j=>j.id)),ready=ids.filter(id=>!blocked.has(id));
      const r=ready.length?await ltCall('bulk',{op,ids:ready,configs}):{done:0,failed:[]};r.failed.push(...unavailable);
      const failedIds=new Set(r.failed.map(f=>f.id));if(op==='remove')await ltAfterRemoval(ids.filter(id=>!failedIds.has(id)));else await ltRefreshJobs();
      if(LT.ui===ui&&ui.isConnected){if(LT.job){LT.job=LT.jobs.find(j=>j.id===LT.job.id)||null;ltUpdateStatus();}ltMessage(r.done+' job'+(r.done===1?'':'s')+' updated.'+(r.failed.length?' '+r.failed.map(f=>f.name+': '+f.error).join(' · '):''),!!r.failed.length);}
    }catch(e){if(LT.ui===ui)ltMessage(e.message,true);}finally{LT.bulkBusy=false;ltSelectionState();}
  }
  async function ltExportMany(selected){
    if(LT.bulkBusy)return;const ui=LT.ui,ids=LT.jobs.filter(j=>!selected||LT.selected.has(j.id)).map(j=>j.id);if(!ids.length)return;
    LT.bulkBusy=true;ltSelectionState();
    try{const r=await ltCall('export-many',{ids,format:ui.querySelector('#ltExportFormat').value});if(r.canceled||LT.ui!==ui||!ui.isConnected)return;
      ltMessage('Exported '+r.written.length+' original transcript'+(r.written.length===1?'':'s')+' to '+r.folder+'.'+(r.skipped.length?' '+r.skipped.length+' unfinished or empty transcript(s) skipped.':'')+(r.failed?.length?' '+r.failed.map(f=>f.name+': '+f.error).join(' · '):''),!!r.failed?.length);
    }catch(e){if(LT.ui===ui)ltMessage(e.message,true);}finally{LT.bulkBusy=false;ltSelectionState();}
  }
  function ltPaintBatch(){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,box=ui.querySelector('#ltBatch'),files=ui.querySelector('#ltBatchFiles');box.hidden=LT.batch.length<2;
    ui.querySelector('#ltBatchSummary').textContent=LT.batch.length+' files · one set of settings';files.replaceChildren();
    for(const file of LT.batch){const row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');name.textContent=String(file).split(/[\\/]/).pop();name.title=file;remove.type='button';remove.textContent='Remove';remove.setAttribute('aria-label','Remove '+name.textContent+' from this batch');remove.onclick=async()=>{LT.batch=LT.batch.filter(f=>f!==file);if(LT.target===file&&LT.batch.length)await ltLoadTarget(LT.batch[0]);else{ltPaintBatch();ltUpdateStatus();}};row.append(name,remove);files.appendChild(row);}
  }
  async function ltThumbs(target,key,count){
    const cacheKey=ltPathKey(target)+'|'+(key||'')+'|'+count;if(LT.thumbCache.has(cacheKey))return LT.thumbCache.get(cacheKey);
    const task=ltCall('thumbs',{target,count}).then(r=>r.frames||[]).catch(()=>[]);LT.thumbCache.set(cacheKey,task);
    if(LT.thumbCache.size>80)LT.thumbCache.delete(LT.thumbCache.keys().next().value);return task;
  }
  async function ltPaintVideo(target,key,request){
    const ui=LT.ui,frames=await ltThumbs(target,key,4);if(LT.ui!==ui||request!==LT.request||!ui?.isConnected)return;const box=ui.querySelector('#ltVideoPreview');box.replaceChildren();box.hidden=!frames.length;
    for(const frame of frames){const figure=document.createElement('figure'),img=document.createElement('img'),caption=document.createElement('figcaption');img.src=frame.src;img.alt='Video frame at '+fmtTime(frame.t);img.width=240;img.height=135;caption.textContent=fmtTime(frame.t);figure.append(img,caption);box.appendChild(figure);}
  }
  function ltPaintJobs(){
    if(!LT.ui?.isConnected)return;const list=LT.ui.querySelector('#ltJobs'),focused=document.activeElement,focusId=focused?.closest('[data-lt-row]')?.dataset.ltRow,focusKind=focused?.dataset.ltFocus;
    const signature=JSON.stringify([LT.jobs.map(j=>[j.id,j.name,j.file]),Object.values(LT.webJobs).map(w=>[w.url,w.title,w.state])]);
    if(list.dataset.signature===signature){
      for(const job of LT.jobs){const b=list.querySelector('[data-job-id="'+job.id+'"]');if(!b)continue;const selected=job.id===LT.job?.id;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));b.dataset.st=ltJobStatusKey(job);const status=b.querySelector('.lt-job-status'),text=ltJobStatusText(job);if(status.textContent!==text)status.textContent=text;
        const priority=b.querySelector('.lt-job-priority');priority.hidden=!job.priority;priority.textContent=job.priority>0?'High priority':'Low priority';b.parentElement.querySelector('.lt-job-select').checked=LT.selected.has(job.id);}
      for(const w of Object.values(LT.webJobs)){const row=[...list.children].find(r=>r.dataset.ltRow===w.url),status=row?.querySelector('.lt-job-status'),button=row?.querySelector('.lt-job');if(status)status.textContent=ltWebStatusText(w);if(button){const selected=!LT.job&&LT.web?.url===w.url;button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));}}
      ltSelectionState();return;
    }
    list.dataset.signature=signature;
    LT.thumbObserver?.disconnect();LT.thumbObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){LT.thumbObserver.unobserve(entry.target);const job=LT.jobs.find(j=>j.id===entry.target.dataset.jobId);if(job){const button=entry.target;ltThumbs(job.file,job.sourceKey,1).then(frames=>{if(!button.isConnected||!frames.length)return;const img=document.createElement('img');img.src=frames[0].src;img.alt='';img.width=160;img.height=90;img.className='lt-job-thumb';button.querySelector('.lt-job-cover').replaceChildren(img);});}}},{root:LT.ui.querySelector('.lt-sidebar'),rootMargin:'100px'});
    const webs=Object.values(LT.webJobs),running=webs.filter(w=>w.state==='running').sort((a,b)=>(b.at||0)-(a.at||0)),rest=webs.filter(w=>w.state!=='running').sort((a,b)=>(b.at||0)-(a.at||0));
    LT.ui.querySelector('#ltJobCount').textContent=String(webs.length+LT.jobs.length);
    list.replaceChildren();
    const card=opts=>{const row=document.createElement('div');row.className='lt-job-row';row.dataset.ltRow=opts.jobId||opts.url;
      if(opts.jobId){const select=document.createElement('input');select.type='checkbox';select.checked=LT.selected.has(opts.jobId);select.className='lt-job-select';select.dataset.ltFocus='select';select.setAttribute('aria-label','Select '+opts.name);select.onchange=()=>{if(select.checked)LT.selected.add(opts.jobId);else LT.selected.delete(opts.jobId);ltSelectionState();};row.appendChild(select);}
      const b=document.createElement('button');b.type='button';b.dataset.ltFocus='open';b.className='lt-job'+(opts.selected?' selected':'');b.dataset.st=opts.st;if(opts.jobId)b.dataset.jobId=opts.jobId;if(opts.web)b.classList.add('lt-web-job');const nm=document.createElement('span');nm.className='lt-job-name';nm.textContent=opts.name;const sm=document.createElement('small');sm.className='lt-job-status';sm.textContent=opts.status;const cover=document.createElement('span');cover.className='lt-job-cover';cover.setAttribute('aria-hidden','true');cover.textContent=opts.web?'Web':'Audio';b.append(cover,nm,sm);const tag=document.createElement('small');tag.className='lt-job-priority';tag.hidden=!opts.priority;tag.textContent=opts.priority>0?'High priority':'Low priority';b.appendChild(tag);b.title=opts.title||opts.name;b.setAttribute('aria-pressed',String(!!opts.selected));b.onclick=opts.onclick;
      const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.className='lt-job-remove';remove.dataset.ltFocus='remove';remove.setAttribute('aria-label','Remove '+opts.name);remove.title='Remove '+opts.name;remove.onclick=()=>opts.jobId?ltRemoveJobs([opts.jobId]):ltRemoveWeb(opts.url);row.append(b,remove);list.appendChild(row);if(opts.jobId)LT.thumbObserver.observe(b);};
    for(const w of running)card({url:w.url,name:w.title||w.url,status:ltWebStatusText(w),st:'preparing',web:true,selected:!LT.job&&LT.web?.url===w.url,title:'Web video · '+w.url,onclick:()=>{const si=ltSlotForUrl(w.url);if(si>=0)ltOpenWeb(si);}});
    for(const job of LT.jobs)card({jobId:job.id,name:job.name,status:ltJobStatusText(job),st:ltJobStatusKey(job),priority:job.priority,selected:job.id===LT.job?.id,title:job.file,onclick:()=>{LT.batch=[job.file];LT.slot=null;LT.web=null;ltLoadTarget(job.file,job.id);}});
    for(const w of rest)card({url:w.url,name:w.title||w.url,status:ltWebStatusText(w),st:w.state==='stopped'?'stopped':'failed',web:true,title:'Web video · '+w.url,onclick:()=>{const si=ltSlotForUrl(w.url);if(si>=0)ltOpenWeb(si);}});
    if(!LT.jobs.length&&!webs.length){const p=document.createElement('p');p.className='hint';p.textContent='Transcribed files, web videos and live streams appear here.';list.appendChild(p);}
    LT.selected=new Set([...LT.selected].filter(id=>LT.jobs.some(j=>j.id===id)));ltSelectionState();
    if(focusId&&focusKind){const row=[...list.children].find(r=>r.dataset.ltRow===focusId),next=row?.querySelector('[data-lt-focus="'+focusKind+'"]');(next||list).focus({preventScroll:true});}
  }
  async function ltRemoveWeb(url){const entry=LT.webJobs[url];if(!entry)return;if(entry.state==='running'){if(!await deckConfirm('Stop and remove this download?','Audio downloading or live recording will stop.','Stop and remove'))return;LT.webDismissed.add(url);await ltCall('web-cancel').catch(e=>ltMessage(e.message,true));}delete LT.webJobs[url];ltPaintJobs();}
  function ltTime(value){const text=String(value||'').trim();if(!text)return null;const parts=text.split(':').map(Number);if(parts.some(n=>!Number.isFinite(n)||n<0)||parts.length>3)throw Error('Use seconds, MM:SS or HH:MM:SS for a time range.');return parts.reduce((n,p)=>n*60+p,0);}
  async function ltStart(){
    if(!LT.info||LT.startBusy!=null)return;const ui=LT.ui,request=LT.request,targets=[...(LT.batch.length?LT.batch:[LT.target])];
    const current=()=>LT.ui===ui&&ui.isConnected&&request===LT.request;let first;const failed=[];
    try{
      const kind=ui.querySelector('#ltEngine').value,language=ui.querySelector('#ltLanguage').value.trim()||'auto';if(!/^(auto|[a-z]{2,3}(?:-[A-Za-z]{2,4})?)$/.test(language))throw Error('Use auto or a language code such as en, hi, ja or zh.');
      const config=kind!=='offline'?ltConfig():undefined;
      const from=ltTime(ui.querySelector('#ltFrom').value)||0,to=ltTime(ui.querySelector('#ltTo').value),audioTrackNumber=ui.querySelector('#ltTrack').selectedIndex,force=targets.length===1&&LT.job?.state==='complete',priority=Number(ui.querySelector('#ltPriority').value),autoChap=ui.querySelector('#ltAutoChap').checked,showAfter=!!LT.showNext;
      localStorage.setItem('deck_transcription_engine',kind);localStorage.setItem('deck_transcription_language',language);LT.startBusy=request;ui.querySelector('#ltStart').disabled=true;
      for(let n=0;n<targets.length;n++){if(current())ltMessage('Adding file '+(n+1)+' of '+targets.length+'…');try{const r=await ltCall('start',{target:targets[n],engine:kind,language,translate:ui.querySelector('#ltTranslate').checked,from,to,audioTrackNumber,priority,force,config});if(!first)first=r;
        if(showAfter){localStorage.setItem('deck_transcript_show_'+r.job.id,'1');localStorage.setItem('deck_transcript_show_pending_'+r.job.id,'1');if(r.cached&&await ltAttach(r.job,await ltCall('read',{id:r.job.id}),true))localStorage.removeItem('deck_transcript_show_pending_'+r.job.id);}
        if(autoChap){if(r.cached)ltAutoChapters(r.job);else localStorage.setItem('deck_transcript_autochap_'+r.job.id,'1');}else localStorage.removeItem('deck_transcript_autochap_'+r.job.id);}catch(e){failed.push(String(targets[n]).split(/[\\/]/).pop()+': '+e.message);}}
      if(current()){const accepted=targets.length-failed.length;ltMessage(accepted+' of '+targets.length+' files added.'+(failed.length?' '+failed.join(' · '):kind==='offline'?' Processing locally. The audio is not uploaded.':kind==='hybrid'?' Speech is recognized on this device. Only subtitle text is sent to '+new URL(config.base).hostname+' for English translation.':' Audio is sent to '+new URL(config.base).hostname+' using '+config.model+'.'),!!failed.length);}
    }catch(e){if(current())ltMessage(e.message,true);}
    finally{LT.showNext=false;if(LT.startBusy===request)LT.startBusy=null;if(current()){if(first&&ltPathKey(first.job.file)===ltPathKey(LT.target)){LT.job=first.job;LT.result=null;try{await ltReadResult(first.job.id);}catch(e){ltMessage(e.message,true);}}ltPaintBatch();}ltUpdateStatus();ltRefreshJobs();}
  }
  async function ltControl(action){const request=LT.request;try{if(!LT.job)return;const id=LT.job.id,r=await ltCall(action,{id,config:action==='resume'&&LT.job.engine!=='offline'?ltResumeConfig(LT.job):undefined});if(request===LT.request&&LT.job?.id===id){LT.job=r.job;ltUpdateStatus();}ltRefreshJobs();}catch(e){if(request===LT.request)ltMessage(e.message,true);}}
  async function ltReadResult(id){const request=LT.request,r=await ltCall('read',{id});if(request!==LT.request||LT.job?.id!==id)return;LT.job=r.job;LT.result=r;ltPaintResult();ltUpdateStatus();}
  function ltUpdateStatus(){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,job=LT.job,active=job&&['queued','preparing','transcribing'].includes(job.state);
    ui.querySelector('#ltStatus').textContent=job?(job.phase+(job.engine!=='offline'?' · '+job.model:'')+(job.error?' · '+job.error:'')+(job.setupProgress!=null?' · '+Math.floor(job.setupProgress)+'%':'')+(job.engine==='ai'&&ltSpeechIssue(job.model)?' · This AI transcript may miss speech or contain incorrect text. Rebuild subtitles offline.':'')):'';
    ui.querySelector('#ltRepair').hidden=!job||job.engine!=='ai';ui.querySelector('#ltRepair').disabled=!!active||!LT.info;
    const progress=ui.querySelector('#ltProgress');progress.hidden=!job||job.state==='complete';progress.value=job?.progress||0;
    let blocked=false;if(ui.querySelector('#ltEngine').value==='ai')try{const cfg=ltConfig();blocked=LT.capability?.provider===cfg.provider&&LT.capability?.base===cfg.base&&LT.capability?.model===cfg.model&&['unsupported','unreliable'].includes(LT.capability.status);} catch (_e) { deckDebugCatch('212-local-transcription', _e); }
    ui.querySelector('#ltStart').disabled=(!LT.info&&!LT.web)||(!!active&&LT.batch.length<2)||LT.startBusy!=null||LT.webBusy||blocked;ui.querySelector('#ltStart').title=active&&LT.batch.length<2?'This file is already queued or being transcribed. Pause or cancel its job first.':LT.startBusy!=null?'Adding your transcription job…':blocked?'Choose an audio-capable model or Offline.':'';ui.querySelector('#ltStart').textContent=LT.batch.length>1?'Transcribe '+LT.batch.length+' files':job?.state==='complete'?'Transcribe again':'Transcribe';
    ui.querySelector('#ltPause').hidden=!active;ui.querySelector('#ltCancel').hidden=!active;ui.querySelector('#ltResume').hidden=!job||!['paused','canceled','failed'].includes(job.state);
    ui.querySelector('#ltWebStop').hidden=!LT.webBusy;ui.querySelector('#ltWebFetch').hidden=!(LT.web&&LT.info&&!LT.webBusy&&!active);
    ui.querySelector('#ltRemove').hidden=!job;ui.querySelector('#ltRemove').textContent='Remove job';
    ui.querySelector('#ltWeb').hidden=!LT.web;ltSelectionState();
    const hint=ui.querySelector('#ltOptionsHint');if(hint)hint.textContent=(ui.querySelector('#ltTranslate').checked?'English':'Original language')+' / '+(ui.querySelector('#ltLanguage').value==='auto'?'Auto-detect':ui.querySelector('#ltLanguage').value);const menu=ui.querySelector('.lt-job-menu');if(menu)menu.hidden=!job;
    const has=!!ltCues().length;for(const id of ['ltCaptions','ltCopy','ltExport'])ui.querySelector('#'+id).disabled=!has;
    ui.querySelectorAll('[data-lt-ai],#ltAskForm button').forEach(b=>b.disabled=job?.state!=='complete'||!has||LT.aiBusy);
  }
  function ltCues(){return LT.result?.edits?.[LT.variant]||LT.result?.segments||[];}
  function ltPaintResult(){
    if(!LT.ui?.isConnected)return;const select=LT.ui.querySelector('#ltVariant');select.replaceChildren();
    for(const name of ['original',...Object.keys(LT.result?.edits||{})]){const option=document.createElement('option');option.value=name;option.textContent=name==='original'?'Original transcript':name;select.appendChild(option);}
    if(!Array.from(select.options).some(o=>o.value===LT.variant))LT.variant='original';select.value=LT.variant;
    const notes=LT.ui.querySelector('#ltSavedNotes');notes.innerHTML='<option value="">Saved AI notes</option>';
    for(const [key,note]of Object.entries(LT.result?.notes||{})){const option=document.createElement('option');option.value=key;option.textContent=note.title||key;notes.appendChild(option);}
    ltPaintLines();ltUpdateStatus();
  }
  function ltPaintLines(){
    if(!LT.ui?.isConnected)return;const cues=ltCues(),query=LT.ui.querySelector('#ltSearch').value.trim().toLowerCase(),issues=DeckTranscriptQuality.review(cues,{from:LT.job?.from,to:LT.job?.to}),source=LT.qualityOnly?issues.map(issue=>({t:issue.t,d:Math.max(.1,(issue.end??issue.t+3)-issue.t),text:issue.message+' '+(cues[issue.index]?.text||''),quality:issue.type})):cues,hits=source.filter(s=>!query||s.text.toLowerCase().includes(query)),box=LT.ui.querySelector('#ltLines');box.replaceChildren();
    const review=LT.ui.querySelector('#ltQualityReview'),summary=LT.ui.querySelector('#ltReviewSummary');review.disabled=!cues.length;review.setAttribute('aria-pressed',String(!!LT.qualityOnly));summary.hidden=!LT.qualityOnly;summary.textContent=issues.length+' possible issues · Select a row to check the recording. Gaps may be silence, and repetitions may be intentional. The original transcript is unchanged.';
    hits.slice(0,LT.limit).forEach(cue=>{const button=document.createElement('button');button.type='button';button.className='lt-cue';if(cue.quality){button.classList.add('lt-quality-cue');button.dataset.quality=cue.quality;}button.dataset.ltCue=String(cue.t);button.dataset.ltEnd=String(cue.t+cue.d);const time=document.createElement('time');time.textContent=fmtTime(cue.t);const text=document.createElement('span');text.textContent=cue.text;button.append(time,text);box.appendChild(button);});
    LT.ui.querySelector('#ltLineCount').textContent=hits.length+' / '+source.length+(LT.qualityOnly?' issues':' lines');LT.ui.querySelector('#ltMore').hidden=hits.length<=LT.limit;
    if(!hits.length){const p=document.createElement('p');p.className='ms-empty';p.textContent=query?'No lines match your search.':LT.qualityOnly?'No issues flagged by these checks. This does not establish transcript accuracy.':LT.job?.state==='complete'?'No speech was detected in this range.':'The transcript will appear here. You can close this view while it runs.';box.appendChild(p);}
  }
  async function ltEngineDetail(){
    if(!LT.ui?.isConnected)return;const ui=LT.ui,kind=ui.querySelector('#ltEngine').value,request=LT.engineRequest=(LT.engineRequest||0)+1;ltPaintModelChoice();
    const current=()=>LT.ui===ui&&ui.isConnected&&request===LT.engineRequest&&ui.querySelector('#ltEngine').value===kind;
    ui.querySelector('#ltCheckAudio').hidden=kind!=='ai';
    const translate=ui.querySelector('#ltTranslate');translate.disabled=kind==='hybrid';translate.checked=kind==='hybrid'||localStorage.getItem('deck_transcription_translate')!=='0';translate.title=kind==='hybrid'?'Online translation always produces English subtitles.':'';
    if(kind==='offline'||kind==='hybrid'){
      try{const r=await ltCall('tools');if(!current())return;LT.tools=r.tools;ui.querySelector('#ltSetup').hidden=!!r.tools.ready;ui.querySelector('#ltFfmpeg').hidden=r.tools.ffmpeg&&r.tools.ffprobe;ui.querySelector('#ltCapability').textContent=!r.tools.ffmpeg||!r.tools.ffprobe?'FFmpeg and ffprobe are required. Locate them if they are already installed.':r.tools.ready?(kind==='hybrid'?'Speech is recognized on this device. Only subtitle text is sent online for English translation.':'Whisper Base is ready. Audio stays on this device.'):'One-time download: a multilingual speech model and the offline engine. Audio stays on this device.';if(kind==='hybrid')try{const cfg=ltConfig();ui.querySelector('#ltCapability').textContent+=' Translation model: '+cfg.model+'.';}catch(e){ui.querySelector('#ltCapability').textContent=e.message;}}catch(e){if(current())ltMessage(e.message,true);}finally{if(current())ltUpdateStatus();}return;
    }
    ui.querySelector('#ltSetup').hidden=true;ui.querySelector('#ltFfmpeg').hidden=!!LT.tools?.ffmpeg&&!!LT.tools?.ffprobe;
    let config;try{config=ltConfig();}catch(e){ui.querySelector('#ltCapability').textContent=e.message;ltUpdateStatus();return;}
    const same=()=>{try{const cfg=ltConfig();return current()&&cfg.provider===config.provider&&cfg.model===config.model&&cfg.base===config.base;}catch(_){return false;}};
    if(LT.capability?.model===config.model&&LT.capability.base===config.base&&LT.capability.provider===config.provider){ltPaintCapability(LT.capability);ltUpdateStatus();return;}
    ui.querySelector('#ltCapability').textContent=config.model+' · checking audio capabilities…';
    try{const r=await ltCall('capability',{config});if(!same())return;LT.capability=r.report;ltPaintCapability(r.report);ltUpdateStatus();}catch(e){if(same())ui.querySelector('#ltCapability').textContent=config.model+' · '+e.message;}
  }
  function ltPaintCapability(report){if(!LT.ui?.isConnected)return;const status={listed:'Audio input is listed for this model',verified:'Audio transcription passed a real speech test',unsupported:'Audio input is not listed. Choose Offline',unknown:'Audio support is unknown. Test it with the public sample',inconclusive:'The audio test did not produce the expected speech',failed:'Audio test failed: '+(report.error||'request rejected')};LT.ui.querySelector('#ltCapability').textContent=report.model+' · '+(status[report.status]||report.status)+(report.warning?' · '+report.warning:'');}
  async function ltCheckAudio(){const ui=LT.ui;let config;const same=()=>{try{const cfg=ltConfig();return LT.ui===ui&&ui.isConnected&&cfg.provider===config.provider&&cfg.base===config.base&&cfg.model===config.model;}catch(_){return false;}};try{config=ltConfig();ui.querySelector('#ltCheckAudio').disabled=true;ltMessage('Testing '+config.model+' with a short public speech sample. Your media is not used for this check.');const r=await ltCall('capability',{config,probe:true});if(!same())return;LT.capability=r.report;ltPaintCapability(r.report);ltUpdateStatus();ltMessage(r.report.status==='verified'?'Your transcription model transcribed the public recording correctly.':r.report.error||r.report.warning||'Review the audio capability result above.',r.report.status!=='verified');}catch(e){if(!config||same())ltMessage(e.message,true);}finally{if(ui.isConnected)ui.querySelector('#ltCheckAudio').disabled=false;}}
  async function ltSetup(){const ui=LT.ui;if(LT.setupBusy){await ltCall('setup-cancel');return;}LT.setupBusy=true;ui.querySelector('#ltSetup').textContent='Cancel download';try{const r=await ltCall('setup');LT.tools=r.tools;ltMessage('Offline transcription is ready.');}catch(e){ltMessage(e.message,true);}finally{LT.setupBusy=false;if(ui.isConnected){ui.querySelector('#ltSetup').textContent='Set up Offline (~148 MB)';ltEngineDetail();}}}
  async function ltAttach(job,result,show=false,variant='original'){
    const cues=result.edits?.[variant]||result.segments||[];if(!cues.length)return 0;let count=0;
    for(let i=0;i<MAX_SLOTS;i++){
      const target=ltFileForSlot(i);if(!target)continue;
      try{const found=await ltCall('lookup',{target});if(found.job?.sourceKey!==job.sourceKey)continue;const current=ltFileForSlot(i);if(current!==target)continue;
        const key='generated:'+job.id+':'+variant,v=plVideo(i);if(!show&&v?.querySelector('track')&&Array.from(v.querySelectorAll('track')).some(t=>t._deckKey===key))continue;
        const wanted=show||(localStorage.getItem('deck_transcript_show_'+job.id)==='1'&&plCfg().subPref[plDir(v._plFile)]!=='off');
        const vtt='WEBVTT\n\n'+cues.map(s=>ltVttTime(s.t)+' --> '+ltVttTime(s.t+s.d)+'\n'+s.text.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'\n').join('\n');
        if(subAttachText(i,vtt,'Generated transcript'+(variant==='original'?'':' · '+variant),job.detectedLanguage==='auto'?'und':job.detectedLanguage||'und',true,{key,kind:'generated',show:wanted,quiet:true})){count++;if(show){const selected=subTracks(i).find(track=>track.showing);if(selected)plSubRemember(v,selected);}}
      } catch (_e) { deckDebugCatch('212-local-transcription', _e); }
    }return count;
  }
  function ltVttTime(time){const ms=Math.max(0,Math.round(time*1000));return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0');}
  async function ltSeek(time){
    if(!LT.job)return;
    if(LT.job.sourceUrl){
      if(LT.job.live){ltMessage('This is a recording of a live stream; its times count from when recording started.');return;}
      const url=LT.job.sourceUrl,generation=LT.request;let si=ltSlotForUrl(url);
      if(si>=0){deckSeekSlot(si,time);LT.slot=si;return;}
      si=typeof LT.slot==='number'?LT.slot:activeSlot;loadUrl(url,si);LT.slot=si;
      // Embedded players accept a seek once they report a position.
      const deadline=Date.now()+30000;await new Promise(resolve=>{const timer=setInterval(()=>{if(Date.now()>deadline||generation!==LT.request){clearInterval(timer);resolve();return;}if(ltSlotForUrl(url)===si&&window.__deck25?.chapterPos?.(si)>=0){clearInterval(timer);deckSeekSlot(si,time);resolve();}},250);});
      return;
    }
    const target=LT.job.file;let si=typeof LT.slot==='number'?LT.slot:activeSlot;
    for(let i=0;i<MAX_SLOTS;i++){if(ltMatchesVideo(plVideo(i),LT.job)){si=i;break;}}
    if(ltMatchesVideo(plVideo(si),LT.job)){deckSeekSlot(si,time);LT.slot=si;return;}
    loadUrl(pathToFileUrl(target),si);LT.slot=si;const generation=LT.request;
    const deadline=Date.now()+30000;await new Promise(resolve=>{const timer=setInterval(()=>{const v=plVideo(si);if(Date.now()>deadline||generation!==LT.request){clearInterval(timer);resolve();return;}if(v&&ltPathKey(v._plFile)===ltPathKey(target)&&v.readyState>=1){clearInterval(timer);deckSeekSlot(si,time);resolve();}},100);});
  }
  function ltPaintNote(text){const box=LT.ui?.querySelector('#ltAiOutput');if(!box)return;box.textContent='';const parts=String(text).split(/(\b\d{1,2}:\d{2}(?::\d{2})?\b)/g);parts.forEach((part,i)=>{if(i%2){const b=document.createElement('button');b.type='button';b.className='lt-note-time';b.textContent=part;b.onclick=()=>ltSeek(ltTime(part));box.appendChild(b);}else box.appendChild(document.createTextNode(part));});}
  function ltChunks(rows,limit=14000){const out=[];let current=[],length=0;for(const row of rows){const size=JSON.stringify(row).length;if(current.length&&length+size>limit){out.push(current);current=[];length=0;}current.push(row);length+=size;}if(current.length)out.push(current);return out;}
  async function ltNoteKey(kind,variant,question){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode([kind,variant,question,aiModel()].join('|')));return kind+'-'+Array.from(new Uint8Array(digest)).map(n=>n.toString(16).padStart(2,'0')).join('');}
  // Map-reduce over transcript parts so long recordings fit the model.
  async function ltNotesRun(job,cues,instruction,status,check){
    if(instruction.startsWith(LT_CHAPTERS)&&typeof aiTopicChapters==='function'){
      const end=cues.reduce((end,c)=>Math.max(end,c.t+(c.d||0)),job.to||job.duration||0);
      const result=await aiTopicChapters(cues,end,{start:job.from||0,onProgress:status,check});
      return result.list.map(c=>fmtTime(c.t)+' '+c.title).join('\n');
    }
    const blocks=ltChunks(cues.map((s,i)=>({i,t:fmtTime(s.t),text:s.text})));let notes=[];
    for(let n=0;n<blocks.length;n++){
      status('Reading transcript · part '+(n+1)+' of '+blocks.length);
      notes.push(await aiChat([{role:'system',content:'Use only the supplied transcript. Preserve actual timestamps. Do not invent facts. Recording context: '+JSON.stringify({name:job.name,durationSeconds:job.duration,language:job.detectedLanguage,from:job.from,to:job.to,track:job.track})+'. '+(blocks.length===1?instruction:'Extract detailed notes relevant to the task, including timestamps: '+instruction)},{role:'user',content:JSON.stringify(blocks[n])}],blocks.length===1?2200:1500));check();
    }
    while(notes.join('\n').length>24000){const groups=ltChunks(notes.map(text=>({text})),18000),reduced=[];for(let n=0;n<groups.length;n++){status('Combining notes · part '+(n+1)+' of '+groups.length);reduced.push(await aiChat([{role:'system',content:'Combine these notes without losing facts relevant to this task or their timestamps: '+instruction},{role:'user',content:groups[n].map(v=>v.text).join('\n\n')}],2000));check();}notes=reduced;}
    const output=notes.length===1?notes[0]:await aiChat([{role:'system',content:'Use only these notes covering the full recording. Keep source timestamps. '+instruction},{role:'user',content:notes.join('\n\n')}],2400);check();return output;
  }
  // Chapters for a finished transcript without the transcript view open:
  // reuses saved chapters, otherwise asks the configured model once.
  const ltAutoChapBusy=new Set();
  async function ltAutoChapters(job){
    if(!job||ltAutoChapBusy.has(job.id))return;localStorage.removeItem('deck_transcript_autochap_'+job.id);
    ltAutoChapBusy.add(job.id);
    try{
      let result=await ltCall('read',{id:job.id});if(result.job?.state!=='complete'||!result.segments?.length)return;
      if(ltChaptersOf(result).length){ltPaintChapters(result.job,result);return;}
      if(!aiModelConfigured()||!aiKey())return;
      const output=await ltNotesRun(result.job,result.segments,LT_CHAPTERS+(typeof deckChapterMinHint==='function'?deckChapterMinHint(ltChapterSpan(result.job)):''),()=>{},()=>{});
      if(ltParseChapters(output).length<2)return;
      await ltCall('save-extra',{id:job.id,extra:{kind:'notes',name:await ltNoteKey('chapters','original',''),title:'Chapters',text:output}});
      result=await ltCall('read',{id:job.id});const painted=ltPaintChapters(result.job,result);
      if(LT.ui?.isConnected&&LT.job?.id===job.id){LT.result=result;ltPaintResult();}
      if(painted)deckToast('Chapters added: '+job.name,'ok');
    }catch(e){if(typeof deckWarn==='function')deckWarn('212-local-transcription:autochap',e);}
    finally{ltAutoChapBusy.delete(job.id);}
  }
  async function ltAi(kind,questionOverride){
    if(!LT.job||LT.job.state!=='complete'||!ltCues().length)return;if(!aiModelConfigured()||!aiKey()){ltMessage('Configure your model in Settings → AI to use these tools.',true);return;}
    const ui=LT.ui,job=LT.job,token=++LT.aiToken,variant=LT.variant,language=ui.querySelector('#ltTranslateLanguage').value.trim()||'English',question=questionOverride||ui.querySelector('#ltQuestion').value.trim();
    if(kind==='ask'&&!question){ui.querySelector('#ltQuestion').focus();return;}
    ui.querySelector('.lt-ai-tools').open=true;LT.aiBusy=true;ltUpdateStatus();ui.querySelector('#ltAiCancel').hidden=false;
    const check=()=>{if(token!==LT.aiToken||!ui.isConnected)throw Error('AI task canceled.');};
    const status=text=>{check();ui.querySelector('#ltAiStatus').textContent=text;};
    try{
      const cues=ltCues(),blocks=ltChunks(cues.map((s,i)=>({i,t:fmtTime(s.t),text:s.text})));let output;
      if(kind==='clean'||kind==='translate'){
        const texts=cues.map(s=>s.text);
        for(let n=0;n<blocks.length;n++){
          status((kind==='clean'?'Cleaning punctuation':'Translating')+' · part '+(n+1)+' of '+blocks.length);
          const answer=await aiChat([{role:'system',content:(kind==='clean'?'Fix punctuation and clear speech-recognition spelling errors. Preserve the speaker’s meaning and language. Never add new claims.':'Translate every line into '+language+'. Preserve meaning; do not summarize.')+' Recording context: '+JSON.stringify({name:job.name,durationSeconds:job.duration,language:job.detectedLanguage,from:job.from,to:job.to,track:job.track})+'. Return ONLY JSON {"lines":[{"i":original numeric index,"text":"text"}]}. Keep every index once; do not change timestamps or merge lines.'},{role:'user',content:JSON.stringify(blocks[n])}],7500);check();
          const data=JSON.parse(answer.replace(/^\s*```(?:json)?\s*/,'').replace(/\s*```\s*$/,'')),expected=new Set(blocks[n].map(s=>s.i)),seen=new Set();
          for(const line of data.lines||[]){if(!expected.has(line.i)||seen.has(line.i)||typeof line.text!=='string'||!line.text.trim())throw Error('The model did not preserve the transcript lines. Your original transcript is unchanged.');seen.add(line.i);texts[line.i]=line.text.trim();}
          if(seen.size!==expected.size)throw Error('The model omitted transcript lines. Retry; your original transcript is unchanged.');
        }
        const name=kind==='clean'?'Cleaned punctuation':'Translated · '+language;await ltCall('save-extra',{id:job.id,extra:{kind:'edit',name,texts}});check();LT.variant=name;await ltReadResult(job.id);status('Saved '+name+'. The original transcript is still available.');return;
      }
      const title=kind==='ask'?'Q: '+question:kind==='chapters'?'Chapters':kind==='quiz'?'Quiz':'Summary';
      const cacheKey=await ltNoteKey(kind,variant,question);
      if(kind!=='chapters'&&LT.result.notes?.[cacheKey]){ltPaintNote(LT.result.notes[cacheKey].text);status('Loaded saved AI notes.');return;}
      const instruction=kind==='ask'?'Answer this question using only the recording: '+question:kind==='chapters'?LT_CHAPTERS+(typeof deckChapterMinHint==='function'?deckChapterMinHint(ltChapterSpan(job)):''):kind==='quiz'?'Write five useful questions about the recording, followed by the answers with timestamps.':'Summarize the recording clearly and list its key moments with timestamps.';
      output=await ltNotesRun(job,cues,instruction,status,check);
      await ltCall('save-extra',{id:job.id,extra:{kind:'notes',name:cacheKey,title,text:output}});check();await ltReadResult(job.id);ltPaintNote(output);ui.querySelector('#ltSavedNotes').value=cacheKey;
      const painted=kind==='chapters'?ltPaintChapters(job,LT.result):0;status(kind==='chapters'&&painted?'Saved chapters · shown under the player.':'Saved AI notes for this file.');
    }catch(e){if(LT.ui===ui&&token===LT.aiToken)ui.querySelector('#ltAiStatus').textContent=e.message;}finally{if(LT.ui===ui&&token===LT.aiToken){LT.aiBusy=false;ui.querySelector('#ltAiCancel').hidden=true;ltUpdateStatus();}}
  }
  async function ltAiForSlot(i,kind){const target=ltFileForSlot(i);if(!target)return false;await ltOpen(target,typeof i==='number'?i:activeSlot);if(LT.job?.state==='complete')await ltAi(kind);else ltMessage('Transcribe this file first, then use the AI tools below.');return true;}
  async function ltQueueSelected(){const indexes=typeof deckQueueSelectedIdx==='function'?deckQueueSelectedIdx():[],items=indexes.map(i=>ytQueue[i]).filter(it=>it&&!it.blobUrl&&deckLocalReal(it.url));if(!items.length){errorLine.textContent='Select local audio or video files in the Media library first.';return false;}await ltOpen(items[0].url);LT.batch=[...new Set(items.map(it=>it.url))];ltPaintBatch();ltUpdateStatus();LT.ui.querySelector('#ltFileDetail').textContent+=' · '+LT.batch.length+' local files share these settings';return true;}
  function ltDecorate(){
    for(let i=0;i<MAX_SLOTS;i++){const v=plVideo(i),bar=v?.closest('.nv-wrap')?.querySelector('.nv-bar');if(bar&&!bar.querySelector('.lt-transcribe')){const b=document.createElement('button');b.type='button';b.className='lt-transcribe nv-btn';b.textContent='T';b.title='Transcribe or view this file’s transcript';b.setAttribute('aria-label',b.title);b.onclick=e=>{e.stopPropagation();ltOpen(v._plFile,i);};bar.appendChild(b);}}
    deckQueueRows().forEach((row,i)=>{const item=ytQueue[i];if(!item||item.blobUrl||!deckLocalReal(item.url)||row.querySelector('.lt-transcribe'))return;const b=duButton('T','Transcribe or view transcript',()=>ltOpen(item.url));b.classList.add('lt-transcribe');(row.querySelector('.q2-acts')||row).appendChild(b);});
  }
  const ltLoaded=new WeakMap();
  async function ltAutoAttach(v){const i=plSlotOf(v);if(i<0||!v._plFile||ltLoaded.get(v)===v._plFile)return;const file=v._plFile;ltLoaded.set(v,file);try{const r=await ltCall('lookup',{target:file});if(v._plFile!==file)return;v._ltSourceTarget=file;v._ltSourceKey=r.job?.sourceKey||null;if(r.job?.state==='complete'){const data=await ltCall('read',{id:r.job.id}),pending=localStorage.getItem('deck_transcript_show_pending_'+r.job.id)==='1';const count=await ltAttach(r.job,data,pending,localStorage.getItem('deck_transcript_variant_'+r.job.id)||'original');if(count&&pending)localStorage.removeItem('deck_transcript_show_pending_'+r.job.id);if(v._plFile===file)ltPaintChapters(r.job,data);}} catch (_e) { deckDebugCatch('212-local-transcription', _e); } }
  // A new file in a native player drops chapters painted for the previous one.
  function ltClearStaleChapters(v){
    const i=plSlotOf(v);if(i<0)return;const strip=document.querySelector('.screen-frame[data-slot="'+i+'"] .deck-chapters[data-lt]');
    if(ltLoaded.get(v)===v._plFile){if(!strip)ltLoaded.delete(v);return;}
    strip?.remove();if(v._ltChapters){v._ltChapters=false;if(typeof dmSetChapters==='function')dmSetChapters(v,[]);}
  }
  // Web slots: show chapters from a saved transcript of the same video.
  const ltWebChecked={};
  async function ltWebChaptersScan(){
    for(let i=0;i<MAX_SLOTS;i++){
      const web=ltWebForSlot(i);if(!web){delete ltWebChecked[i];continue;}if(ltWebChecked[i]===web.url)continue;ltWebChecked[i]=web.url;
      try{const found=await ltCall('web-find',{url:web.url});if(!found.file||slots[i]?.url!==web.url)continue;const r=await ltCall('lookup',{target:found.file});if(r.job?.state!=='complete')continue;ltPaintChapters(r.job,await ltCall('read',{id:r.job.id}));} catch (_e) { deckDebugCatch('212-local-transcription', _e); }
    }
  }
  try{
    deckHookAfter('renderQueue','212-transcription-cards',ltDecorate,{order:deckWrapperOrder()});
    document.addEventListener('loadedmetadata',e=>{if(e.target?.matches?.('video.nv-main')){ltDecorate();ltClearStaleChapters(e.target);ltAutoAttach(e.target);}},true);
    // After a slot loads (and its own chapter lookup has run), offer transcript chapters.
    deckHookAfter('loadUrl','212-transcript-web-chapters',()=>{setTimeout(ltWebChaptersScan,3000);},{order:deckWrapperOrder()});
    const previousTranscript=transcriptOpen;transcriptOpen=function(i){const target=ltFileForSlot(i);return target?ltOpen(target,i):previousTranscript.apply(this,arguments);};
    const previousRecap=aiRecap;aiRecap=function(i){return ltFileForSlot(i)?ltAiForSlot(i,'summary'):previousRecap.apply(this,arguments);};
    const previousChapters=aiChapters;aiChapters=async function(i,options){const target=ltFileForSlot(i);if(!target)return previousChapters.apply(this,arguments);const tr=typeof subAITranscript==='function'?await subAITranscript(typeof i==='number'?i:activeSlot):null;if(tr&&tr.segments&&tr.segments.length)return previousChapters.call(this,i,options);return ltAiForSlot(i,'chapters');};
    const previousQuiz=aiQuiz;aiQuiz=function(i){return ltFileForSlot(i)?ltAiForSlot(i,'quiz'):previousQuiz.apply(this,arguments);};
    // One transcribe action for everything: the active slot's local file, web
    // video or live stream; files can also be picked when the slot is empty.
    const ltTranscribeHere=async()=>{const i=activeSlot,file=ltFileForSlot(i);if(file)return ltOpen(file,i);if(ltWebForSlot(i))return ltOpenWeb(i);await ltOpen();return ltPick();};
    deckPaletteExtra.push({label:'Transcribe the active slot (file, web video or live stream)…',run:()=>ltTranscribeHere(),icon:'text',hay:'transcription transcribe speech audio video file web stream live subtitles whisper local chapters'});
    deckPaletteExtra.push({label:'Transcripts & background jobs…',run:()=>ltOpen(),icon:'text',hay:'transcription jobs resume saved offline web live stream'});
    deckPaletteExtra.push({label:'Transcribe selected local queue files…',run:()=>ltQueueSelected(),hay:'batch transcription media queue selected audio video files'});
    const button=document.createElement('button');button.type='button';button.id='localTranscriptsBtn';button.textContent='Saved transcripts…';button.title='Transcribe a local file, web video or live stream; manage saved transcripts';button.onclick=()=>ltTranscribeHere();document.getElementById('moreMenu')?.appendChild(button);
    const batchButton=document.createElement('button');batchButton.type='button';batchButton.id='qTranscribeSelBtn';batchButton.className='library-toggle';batchButton.textContent='Transcribe selected';batchButton.title='Transcribe selected local queue files in the background';batchButton.onclick=()=>{deckCloseQueueTools();ltQueueSelected();};(document.querySelector('.queue-tools-pop')||document.querySelector('#queuePanel .q-tools'))?.appendChild(batchButton);
    window.deck?.onTranscription?.(async event=>{
      if(event.setup){if(LT.ui?.isConnected)ltMessage(event.setup.phase+' · '+Math.floor(event.setup.percent)+'%');return;}
      const prior=event.job&&LT.jobs.find(j=>j.id===event.job.id)?.state;
      if(event.job&&!event.resultChanged&&prior!==event.job.state&&!LT.ui?.isConnected){if(event.job.state==='complete')deckToast('Transcript ready: '+event.job.name+' · Open Transcripts to read it.','ok');if(event.job.state==='failed')deckToast('Transcription needs attention: '+event.job.name+' · '+event.job.error,'err');}
      if(event.job){const at=LT.jobs.findIndex(j=>j.id===event.job.id);if(at>=0)LT.jobs[at]=event.job;else LT.jobs.unshift(event.job);}
      if(event.removed){LT.jobs=LT.jobs.filter(j=>j.id!==event.removed);LT.selected.delete(event.removed);if(LT.job?.id===event.removed){LT.aiToken++;LT.aiBusy=false;LT.job=null;LT.result=null;if(LT.ui?.isConnected)ltPaintResult();}}
      if(LT.ui?.isConnected){ltPaintJobs();if(event.job&&event.job.id===LT.job?.id){LT.job=event.job;ltUpdateStatus();if(event.job.state==='complete'||event.resultChanged||event.job.completedChunks>(LT.result?.job?.completedChunks||0))try{await ltReadResult(event.job.id);}catch(e){ltMessage(e.message,true);}}}
      if(event.web){const url=String(event.web.url||'');if(LT.webDismissed.has(url))return;const entry=LT.webJobs[url]||{url,title:LT.web?.url===url?LT.web.title:url,at:Date.now()};LT.webJobs[url]={...entry,url,title:entry.title||url,phase:event.web.phase,percent:event.web.percent,state:'running'};ltPaintJobs();if(LT.ui?.isConnected&&LT.web&&event.web.url===LT.web.url)ltMessage(event.web.phase+(event.web.percent>0&&!/Recording/.test(event.web.phase)?' · '+Math.floor(event.web.percent)+'%':''));return;}
      if(event.job?.state==='complete'){try{const r=await ltCall('read',{id:event.job.id}),pending=localStorage.getItem('deck_transcript_show_pending_'+event.job.id)==='1';const count=await ltAttach(event.job,r,pending);if(count&&pending)localStorage.removeItem('deck_transcript_show_pending_'+event.job.id);if(localStorage.getItem('deck_transcript_autochap_'+event.job.id)==='1')ltAutoChapters(event.job);else if(event.resultChanged)ltPaintChapters(event.job,r);} catch (_e) { deckDebugCatch('212-local-transcription', _e); } }
    });
    // A "Transcript ready" notification opens the finished job in this window.
    window.deck?.onTranscriptionOpen?.(async data => {
      try {
        const target = data?.file;
        if (!target) return;
        await ltOpen(target);
        if (data.id && LT.job?.id !== data.id) await ltLoadTarget(target, data.id);
      } catch (e) { if (typeof deckWarn === 'function') deckWarn('212-local-transcription:open-notification', e); }
    });
    let lastHighlight=null;
    setInterval(()=>{if(LT.ui?.isConnected&&!document.hidden&&LT.job&&['queued','preparing','transcribing'].includes(LT.job.state))ltRefreshJobs();},3000);
    let lastCueKey=undefined,lastCueRows=null,lastCueBoxCount=-1;
    setInterval(()=>{
      if(!LT.ui?.isConnected||!LT.job)return;
      let time;
      if(LT.job.sourceUrl)time=ltJobTime(LT.job);
      else{let v=plVideo(typeof LT.slot==='number'?LT.slot:activeSlot);if(!ltMatchesVideo(v,LT.job))v=Array.from({length:MAX_SLOTS},(_,i)=>plVideo(i)).find(player=>ltMatchesVideo(player,LT.job));time=v?v.currentTime||0:null;}
      const cueBoxCount=LT.ui.querySelector('#ltLines')?.childElementCount??-1;
      const rowsDetached=!!(lastCueRows&&(lastCueRows.length&&!lastCueRows[0].isConnected||cueBoxCount!==lastCueBoxCount));
      if(time==null){
        if(lastCueKey!==null||rowsDetached){LT.ui.querySelectorAll('.lt-current-cue').forEach(row=>row.classList.remove('lt-current-cue'));lastCueKey=null;lastCueRows=null;lastCueBoxCount=-1;}
        return;
      }
      let cueKey=null;
      for(const cue of ltCues()){const start=Number(cue.t),end=start+Number(cue.d);if(time>=start&&time<end)cueKey=start+'|'+end+'|'+(cue.text||'');}
      if(cueKey===lastCueKey&&!rowsDetached)return;
      let active=null;
      lastCueRows=LT.ui.querySelectorAll('.lt-cue');
      lastCueRows.forEach(row=>{const yes=time>=Number(row.dataset.ltCue)&&time<Number(row.dataset.ltEnd);row.classList.toggle('lt-current-cue',yes);if(yes)active=row;});
      lastCueBoxCount=cueBoxCount;lastCueKey=cueKey;
      if(active&&active!==lastHighlight&&LT.ui.querySelector('#ltFollow').checked&&!LT.ui.querySelector('#ltSearch').value){active.scrollIntoView({block:'nearest'});lastHighlight=active;}
    },500);
    setTimeout(ltDecorate,500);
    // Slot context menu: local files open their transcript, web videos/streams the web flow.
    const ltTranscribeSlot=i=>{const file=ltFileForSlot(i);if(file)return ltOpen(file,i);return ltOpenWeb(i);};
    Object.assign(window.__deck25,{transcribeSlot:ltTranscribeSlot,transcribeSlotKind:i=>ltFileForSlot(i)?'local':ltWebForSlot(i)?'web':null,transcriptChapters:(text)=>ltParseChapters(text),localTranscriptOpen:(target,i)=>ltOpen(target,i),localTranscriptAi:(kind)=>ltAi(kind),localTranscriptSelected:()=>ltQueueSelected()});
  }catch(e){if(typeof deckWarn==='function')deckWarn('212-local-transcription',e);}
  })();

  }, ["transcript","airecap"]);
  DeckStartup.expose("transcription", window.__deck25, ["transcribeSlot","transcribeSlotKind","transcriptChapters","localTranscriptOpen","localTranscriptAi","localTranscriptSelected"]);
