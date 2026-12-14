(function(){
    let signature='',saving=Promise.resolve();
    const modal=document.querySelector('#settingsModal .modal');if(!modal)return;
    const section=document.createElement('div');section.className='settings-section';section.textContent='Date & time';section.id='dateTimeSection';
    const box=document.createElement('div');box.className='dt-settings';box.innerHTML='<p class="hint">Pick a preset or type any pattern.</p>'
      +'<div class="row"><label for="setDateFormat">Date format</label><input id="setDateFormat" type="text" list="setDateFormatPresets" maxlength="120" placeholder="dd-MM-yy" autocomplete="off" spellcheck="false"><datalist id="setDateFormatPresets"></datalist></div>'
      +'<div class="row"><label for="setTimeFormat">Time format</label><input id="setTimeFormat" type="text" list="setTimeFormatPresets" maxlength="120" placeholder="HH:mm:ss" autocomplete="off" spellcheck="false"><datalist id="setTimeFormatPresets"></datalist></div>'
      +'<div class="row"><label for="setDateLocale">Language / region</label><input id="setDateLocale" type="text" list="dateLocales" placeholder="System default" autocomplete="off" spellcheck="false"><datalist id="dateLocales"></datalist></div>'
      +'<div class="row"><label for="setDateTimeZone">Display timezone</label><input id="setDateTimeZone" type="text" list="dateTimeZones" placeholder="System timezone" autocomplete="off" spellcheck="false"><datalist id="dateTimeZones"></datalist></div>'
      +'<p id="dateTimePreview" class="dt-preview" role="status"></p><p id="dateTimeError" role="status"></p>'
      +'<button type="button" id="dateTimeReset">Restore date/time defaults</button>';
    const anchor=modal.querySelector(':scope > .actions');modal.insertBefore(section,anchor);modal.insertBefore(box,anchor);
    const $=s=>box.querySelector(s),sample=new Date(2026,9,19,14,5,9,123);
    // Presets stay one click away in the datalist; the field itself takes any pattern.
    for(const [id,values,kind]of [['setDateFormat',DeckDateTime.datePresets,'date'],['setTimeFormat',DeckDateTime.timePresets,'time']]){const list=$('#'+id+'Presets');for(const value of values){const o=document.createElement('option');o.value=value;o.label=DeckDateTime.format(sample,value,{...DeckDateTime.defaults,dateLocale:'en-GB'},kind);list.append(o);}}
    // Populate the 400+ IANA timezone options lazily when the timezone input is focused.
    let zonesLoaded=false;
    function ensureZones(){if(zonesLoaded)return;zonesLoaded=true;let zones=[];try{zones=Intl.supportedValuesOf('timeZone');} catch (_e) { deckDebugCatch('213-date-time-settings', _e); }const frag=document.createDocumentFragment();for(const zone of ['UTC',...zones]){const o=document.createElement('option');o.value=zone;frag.append(o);}$('#dateTimeZones').append(frag);}
    $('#setDateTimeZone').addEventListener('focus',ensureZones,{once:true});
    $('#setDateTimeZone').addEventListener('pointerdown',ensureZones,{once:true});
    for(const locale of ['en-IN','en-GB','en-US','en-CA','en-AU','hi-IN','fr-FR','de-DE','es-ES','it-IT','pt-BR','ja-JP','ko-KR','zh-CN','ar-SA','ru-RU','nl-NL','sv-SE']){const o=document.createElement('option');o.value=locale;$('#dateLocales').append(o);}
    function prefs(){return {dateFormat:$('#setDateFormat').value.trim()||DeckDateTime.defaults.dateFormat,timeFormat:$('#setTimeFormat').value.trim()||DeckDateTime.defaults.timeFormat,dateLocale:$('#setDateLocale').value.trim(),dateTimeZone:$('#setDateTimeZone').value.trim()};}
    function preview(){let text='—';try{text=DeckDateTime.dateTime(Date.now(),prefs());} catch (_e) { deckDebugCatch('213-date-time-settings', _e); }const node=$('#dateTimePreview');if(node)node.textContent='Preview: '+text;}
    function sync(){const p=deckDatePrefs();$('#setDateFormat').value=p.dateFormat;$('#setTimeFormat').value=p.timeFormat;$('#setDateLocale').value=p.dateLocale||'';$('#setDateTimeZone').value=p.dateTimeZone||'';preview();}
    async function save(){const p=prefs();
      try{
        if(!DeckDateTime.validPattern(p.dateFormat,'date'))throw Error('Use a date pattern such as dd-MM-yy.');
        if(!DeckDateTime.validPattern(p.timeFormat,'time'))throw Error('Use a time pattern such as HH:mm:ss.');
        new Intl.DateTimeFormat(p.dateLocale||undefined,{timeZone:p.dateTimeZone||undefined});$('#dateTimeError').textContent='';Object.assign(appSettings,p);localStorage.setItem('deck_date_time_v1',JSON.stringify(p));preview();window.dispatchEvent(new Event('deck-date-format-changed'));saving=saving.catch(()=>{}).then(()=>window.deck?.setSettings?.(p));await saving;}
      catch(e){$('#dateTimeError').textContent=/timezone|time zone|locale|language tag/i.test(e.message)?'Enter a valid region or timezone, e.g. en-IN, Asia/Kolkata.':e.message;}
    }
    box.addEventListener('input',e=>{if(/^set(Date|Time)/.test(e.target.id||''))preview();});
    box.addEventListener('change',e=>{if(/^set(Date|Time)/.test(e.target.id||''))save();});
    $('#dateTimeReset').onclick=async()=>{Object.assign(appSettings,DeckDateTime.defaults);localStorage.setItem('deck_date_time_v1',JSON.stringify(DeckDateTime.defaults));sync();await save();};
    function refresh(){const next=JSON.stringify(deckDatePrefs());if(next===signature)return;signature=next;sync();if(document.querySelector('#fxModal.history-stats-dialog.open'))hsRefresh();document.querySelectorAll('[data-deck-timestamp]').forEach(e=>{e.textContent=(e.dataset.deckTimeKind==='time'?deckTime:e.dataset.deckTimeKind==='date'?deckDate:deckDateTime)(e.dataset.deckTimestamp);});}
    window.addEventListener('deck-date-format-changed',refresh);window.deck?.onSettingsChanged?.(()=>refresh());window.addEventListener('storage',e=>{if(e.key==='deck_date_time_v1'){try{Object.assign(appSettings,JSON.parse(e.newValue||'{}'));} catch (_e) { deckDebugCatch('213-date-time-settings', _e); }refresh();}});
    Object.assign(window.__deck25,{dateFormat:(value,kind)=>kind==='date'?deckDate(value):kind==='time'?deckTime(value):deckDateTime(value),dateSettings:()=>deckDatePrefs()});
    sync();signature=JSON.stringify(deckDatePrefs());try{DECK_SECTION_ICONS['date & time']='clock';deckApplyIcons();} catch (_e) { deckDebugCatch('213-date-time-settings', _e); }
  })();