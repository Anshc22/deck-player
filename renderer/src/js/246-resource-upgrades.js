  function deckQuotaOptions(){return DeckQuotaAlerts.options({enabled:localStorage.getItem('deck_ai_quota_alerts')!=='0',percent:Number(localStorage.getItem('deck_ai_quota_percent')??20),balance:Number(localStorage.getItem('deck_ai_quota_balance')??1)});}
  function deckQuotaDescription(signal){const n=signal.remaining.toLocaleString(undefined,{maximumFractionDigits:2});return signal.label+': '+n+(signal.unit==='%'?'% left':' '+signal.unit+' left')+(signal.remaining<=0?' · exhausted':'')+(signal.resetsAt?' · resets '+deckDateTime(signal.resetsAt):'');}
  async function deckSaveChart(canvas,name,title,legend=[]){
    const snapshot=canvas?._deckChartSnapshot;if(!snapshot)throw Error('Wait for the chart to finish drawing.');
    const {start,end}=snapshot.options,subtitle=(Number.isFinite(start)&&Number.isFinite(end)?deckDateTime(start)+' → '+deckDateTime(end)+' · ':'')+'Style: '+(snapshot.options.style||'area');
    const image=DeckChartExport.png(canvas,{title,subtitle,legend});
    if(window.deck?.saveChartImage)return window.deck.saveChartImage({name,dataURL:image.dataURL});
    const a=document.createElement('a');a.href=image.dataURL;a.download='deck-'+name+'.png';a.click();return {ok:true};
  }
  function deckChartExportButton(parent,canvas,name,title,legend){
    const b=document.createElement('button');b.type='button';b.textContent='Export PNG…';b.title='Save this chart’s style, range, units and theme as a high-resolution image';
    const status=document.createElement('span');status.className='chart-export-status';status.setAttribute('role','status');parent.append(b,status);
    b.onclick=async()=>{b.disabled=true;status.textContent='Exporting…';try{const r=await deckSaveChart(canvas,name,title,legend);status.textContent=r.ok?'Chart saved'+(r.file?': '+r.file:'.'):r.cancelled?'Export cancelled.':'Export failed: '+(r.error||'Please retry.');}catch(e){status.textContent='Export failed: '+e.message;}finally{b.disabled=false;}};return b;
  }
  (function(){
    let busy=false,revision=0,stopped=false;
    const main=deckSessionMainWindow();
    async function check(force=false){
      if(!main||busy||stopped||!deckQuotaOptions().enabled||!force&&(document.hidden||deckAppHidden))return [];
      busy=true;const ticket=revision,events=[];
      try{
        let vault={};try{vault=aiRoutingRead('deck_ai_vault_v1',{})||{};} catch (_e) { deckDebugCatch('246-resource-upgrades', _e); }
        for(const provider of ['opencode-go','openrouter','deepseek']){
          const definition=aiProviderById(provider),active=provider===aiProviderId(),key=active?aiKey():vault.keys?.[definition?.keyGroup||provider],base=active?aiBase():vault.prov?.[provider]?.base||definition?.base;
          if(!key||!base)continue;const result=await window.deck?.aiAllowanceRead?.({provider,key,base});
          if(ticket!==revision||stopped||!deckQuotaOptions().enabled)return events;
          let state={};try{state=JSON.parse(localStorage.getItem('deck_ai_quota_seen_v1')||'{}')||{};} catch (_e) { deckDebugCatch('246-resource-upgrades', _e); }
          const next=DeckQuotaAlerts.advance(state,result,deckQuotaOptions());localStorage.setItem('deck_ai_quota_seen_v1',JSON.stringify(next.state));
          if(next.events.length){const name=definition?.name||provider,text=name+' quota: '+next.events.map(deckQuotaDescription).join('; ');deckToast(text,next.events.some(e=>e.level===3)?'err':'info',{group:'ai-quota-'+provider,action:{label:'View usage',run:()=>deckAiUsageOpen()}});events.push(...next.events);window.dispatchEvent(new CustomEvent('deck-quota-alert',{detail:{provider,signals:next.events}}));}
        }
      }catch(e){deckWarn('quota-check',e);}finally{busy=false;if(ticket!==revision&&!stopped)setTimeout(()=>check(),0);}return events;
    }
    const changed=()=>{revision++;if(main)setTimeout(()=>check(),0);};
    deckSettingsToggle({id:'setQuotaAlerts',key:'deck_ai_quota_alerts',def:true,section:'AI',label:'Alert when provider quota is low',hint:'Checks connected supported providers every five minutes while Deck is visible. Alerts repeat only after recovery, reset or a more severe level.',onChange:changed});
    deckSettingsNumber({id:'setQuotaPercent',key:'deck_ai_quota_percent',def:20,min:0,max:100,step:1,section:'AI',label:'Quota alert threshold (%)',hint:'Applies to reported percentage windows and limited API-key budgets. Zero alerts only when exhausted.',onChange:changed});
    deckSettingsNumber({id:'setQuotaBalance',key:'deck_ai_quota_balance',def:1,min:0,max:1000000,step:.01,section:'AI',label:'Credit balance alert threshold',hint:'For providers reporting credit instead of a percentage. Uses the provider’s reported currency; no conversion.',onChange:changed});
    if(main){const timer=setInterval(()=>check(),300000),first=setTimeout(()=>check(),10000);window.addEventListener('storage',e=>{if(!e.key||['deck_ai_vault_v1','deck_ai_quota_alerts','deck_ai_quota_percent','deck_ai_quota_balance'].includes(e.key))changed();});document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});window.addEventListener('pagehide',()=>{stopped=true;revision++;clearInterval(timer);clearTimeout(first);},{once:true});}
    Object.assign(window.__deck25,{quotaCheck:check,quotaOptions:deckQuotaOptions,exportChart:(canvas,options)=>DeckChartExport.png(canvas,options)});
  })();
