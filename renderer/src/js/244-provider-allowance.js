  // Account allowances are provider reads, separate from Deck's request ledger.
  function deckProviderAllowanceMount(parent,options,alive=()=>parent.isConnected){
    const box=document.createElement('section');box.className='provider-allowance';box.setAttribute('aria-label','Provider account usage');
    const heading=document.createElement('h3');heading.textContent='Provider account usage';
    const grid=document.createElement('div');grid.className='provider-allowance-grid';
    const note=document.createElement('p');note.className='hint';note.setAttribute('role','status');
    const refresh=document.createElement('button');refresh.type='button';refresh.textContent='Refresh usage';
    const warning=document.createElement('p');warning.className='provider-quota-status';warning.setAttribute('role','status');warning.hidden=true;
    box.append(heading,grid,warning,note,refresh);parent.append(box);
    let ticket=0,busy=false,signature='',lastAt=0,stopped=false;
    const number=n=>Number(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
    const card=(label,value,detail)=>{const el=document.createElement('div'),title=document.createElement('small'),strong=document.createElement('strong'),hint=document.createElement('small');title.textContent=label;strong.textContent=value;hint.textContent=detail||'';el.append(title,strong,hint);grid.append(el);};
    async function update(force=false){
      if(stopped||!alive()){stop();return;}
      if(document.hidden||(typeof deckAppHidden!=='undefined'&&deckAppHidden)||!box.getClientRects().length)return;
      const p=options(),sig=JSON.stringify(p);
      if(sig===signature&&(busy||(!force&&Date.now()-lastAt<60000)))return;
      signature=sig;lastAt=Date.now();const current=++ticket;busy=true;refresh.disabled=true;grid.replaceChildren();warning.hidden=true;note.textContent='Reading provider usage…';
      try{
        const r=await window.deck?.aiAllowanceRead?.(p);
        if(current!==ticket||stopped||!alive())return;
        if(!r)throw Error('bridge');
        for(const w of r.windows||[])card(w.label,w.remaining==null?'Not reported':number(w.remaining)+'% left',w.resetsAt?'Resets '+deckDateTime(w.resetsAt):'Reset time not reported');
        for(const b of r.balances||[])card(b.label,b.unlimited?'No key budget limit':b.remaining==null?'Not reported':number(b.remaining)+' '+b.currency,b.detail||'');
        const signals=typeof deckQuotaOptions==='function'?DeckQuotaAlerts.signals(r,deckQuotaOptions()):[];warning.hidden=!signals.length;warning.dataset.level=String(Math.max(0,...signals.map(s=>s.level)));warning.textContent=signals.map(deckQuotaDescription).join(' · ');
        note.textContent=(aiProviderById(p.provider)?.name||p.provider)+': '+r.note+(r.at?' Updated '+deckDateTime(r.at)+'.':'');
      }catch(_){if(current===ticket&&alive())note.textContent='Provider usage unavailable. Use Refresh usage to retry.';}
      finally{if(current===ticket){busy=false;refresh.disabled=false;}}
    }
    function stop(){if(stopped)return;stopped=true;ticket++;clearInterval(timer);observer.disconnect();}
    refresh.onclick=()=>update(true);
    const timer=setInterval(()=>update(),15000),observer=new MutationObserver(()=>{if(!alive())stop();});
    // Watch only this view's ancestors; a body-wide observer would run for
    // every playback tick, table cell update and chat message.
    for(let el=box.parentElement;el;el=el.parentElement)observer.observe(el,{childList:true,attributes:true,attributeFilter:['class']});
    update();return {update,stop,box};
  }
  function deckProviderAllowanceSaved(parent,alive){
    const label=document.createElement('label'),select=document.createElement('select');label.textContent='Connected provider ';select.setAttribute('aria-label','Provider account to inspect');label.append(select);parent.append(label);
    let vault={};try{vault=aiRoutingRead('deck_ai_vault_v1',{})||{};} catch (_e) { deckDebugCatch('244-provider-allowance', _e); }
    for(const p of AI_PROVIDERS.filter(p=>p.id===aiProviderId()||['opencode-go','openrouter','deepseek'].includes(p.id)&&vault.keys?.[p.keyGroup||p.id])){const o=document.createElement('option');o.value=p.id;o.textContent=p.name;select.append(o);}
    select.value=aiProviderId();
    const view=deckProviderAllowanceMount(parent,()=>{const provider=select.value,p=aiProviderById(provider);let saved={};try{saved=aiRoutingRead('deck_ai_vault_v1',{})||{};} catch (_e) { deckDebugCatch('244-provider-allowance', _e); }return provider===aiProviderId()?{provider,base:aiBase(),key:aiKey()}:{provider,base:saved.prov?.[provider]?.base||p.base,key:saved.keys?.[p.keyGroup||provider]||''};},alive);
    select.onchange=()=>view.update(true);return view;
  }
  (function(){
    const modal=document.getElementById('settingsModal');if(!modal)return;let view=null,debounce=0;
    const open=()=>modal.classList.contains('open');
    const options=()=>({provider:document.getElementById('aiProvider')?.value||aiProviderId(),base:document.getElementById('aiBase')?.value||'',key:document.getElementById('aiKey')?.value||''});
    function sync(){
      if(!open()){clearTimeout(debounce);view?.stop();view?.box.remove();view=null;return;}
      if(!view){const anchor=document.getElementById('aiProvider')?.closest('.row');if(!anchor)return;const holder=document.createElement('div');holder.className='provider-allowance-host';anchor.after(holder);view=deckProviderAllowanceMount(holder,options,()=>open()&&holder.isConnected);const remove=view.box.remove.bind(view.box);view.box.remove=()=>{remove();holder.remove();};}
      view.update();
    }
    new MutationObserver(sync).observe(modal,{attributes:true,attributeFilter:['class']});
    for(const id of ['aiProvider','aiBase','aiKey'])for(const event of ['change','input'])document.getElementById(id)?.addEventListener(event,()=>{clearTimeout(debounce);debounce=setTimeout(sync,400);});
    // Imported/cleared keys also update draft inputs without input events.
    modal.addEventListener('click',()=>{clearTimeout(debounce);debounce=setTimeout(sync,400);});
    window.addEventListener('storage',()=>view?.update());
  })();
