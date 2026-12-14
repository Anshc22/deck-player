  // Browser tools share the slot's guest and teardown. Captures are local PNGs.
  const DECK_WEB_SEARCH_ENGINES = {
    google: 'https://www.google.com/search?q=%s',
    duckduckgo: 'https://duckduckgo.com/?q=%s',
    bing: 'https://www.bing.com/search?q=%s',
    brave: 'https://search.brave.com/search?q=%s',
    startpage: 'https://www.startpage.com/do/search?q=%s'
  };
  function deckWebsiteSearchUrl(query) {
    let pref = 'google';
    try { pref = String(localStorage.getItem('deck_website_search_engine') || 'google').trim(); } catch (_) {}
    const tpl = DECK_WEB_SEARCH_ENGINES[pref.toLowerCase()] || (/^https?:\/\/.*%s/i.test(pref) ? pref : DECK_WEB_SEARCH_ENGINES.google);
    return tpl.replace('%s', encodeURIComponent(query));
  }
  (function wireWebSearchSettings() {
    const picker = document.getElementById('setWebSearchEngine');
    const customRow = document.getElementById('setWebSearchCustomRow');
    const customInp = document.getElementById('setWebSearchCustom');
    if (!picker) return;
    const opts = [...picker.querySelectorAll('.set-web-engine-opt[data-engine]')];
    function paint(activeKey) {
      opts.forEach(btn => {
        const on = btn.dataset.engine === activeKey;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
      });
      if (customRow) customRow.hidden = activeKey !== 'custom';
    }
    function sync() {
      let pref = 'google';
      try { pref = String(localStorage.getItem('deck_website_search_engine') || 'google').trim(); } catch (_) {}
      const low = pref.toLowerCase();
      if (DECK_WEB_SEARCH_ENGINES[low]) {
        paint(low);
      } else if (/^https?:\/\/.*%s/i.test(pref)) {
        if (customInp && customInp.value !== pref) customInp.value = pref;
        paint('custom');
      } else {
        paint('google');
      }
    }
    function choose(key, focusCustom) {
      if (DECK_WEB_SEARCH_ENGINES[key]) {
        try { localStorage.setItem('deck_website_search_engine', key); } catch (_) {}
        paint(key);
        return;
      }
      paint('custom');
      if (customInp) {
        const val = customInp.value.trim();
        if (/^https?:\/\/.*%s/i.test(val)) {
          try { localStorage.setItem('deck_website_search_engine', val); } catch (_) {}
        }
        if (focusCustom) setTimeout(() => { try { customInp.focus(); } catch (_) {} }, 0);
      }
    }
    picker.addEventListener('click', e => {
      const btn = e.target.closest?.('.set-web-engine-opt[data-engine]');
      if (!btn) return;
      choose(btn.dataset.engine, btn.dataset.engine === 'custom');
    });
    picker.addEventListener('keydown', e => {
      const cur = e.target.closest?.('.set-web-engine-opt[data-engine]');
      if (!cur) return;
      const idx = opts.indexOf(cur);
      if (idx < 0) return;
      let next = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (idx + 1) % opts.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (idx - 1 + opts.length) % opts.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = opts.length - 1;
      if (next < 0) return;
      e.preventDefault();
      opts[next].focus();
      choose(opts[next].dataset.engine, false);
    });
    if (customInp) {
      const onCustom = () => {
        const val = customInp.value.trim();
        if (!val) { customInp.setCustomValidity(''); return; }
        if (/^https?:\/\/.*%s/i.test(val)) {
          customInp.setCustomValidity('');
          try { localStorage.setItem('deck_website_search_engine', val); } catch (_) {}
        } else {
          customInp.setCustomValidity('Enter an https:// URL containing %s');
        }
      };
      customInp.addEventListener('input', onCustom);
      customInp.addEventListener('change', () => { onCustom(); if (!customInp.checkValidity()) customInp.reportValidity(); });
    }
    sync();
    const sm = document.getElementById('settingsModal');
    if (sm) new MutationObserver(() => { if (sm.classList.contains('open')) sync(); }).observe(sm, { attributes: true, attributeFilter: ['class'] });
  })();
  function deckWebsiteAddress(text, opts){
    const value=String(text||'').trim();if(!value)return '';
    if(value.toLowerCase()==='about:blank')return 'about:blank';
    const isHostPort=/^[a-z0-9-]+(?:\.[a-z0-9-]+)*:\d{1,5}(?:[/?#].*)?$/i.test(value);
    if(!isHostPort&&/^[a-z][a-z0-9+.-]*:/i.test(value)&&!/^https?:/i.test(value))return '';
    if(opts&&opts.completeDotCom&&!/\s/.test(value)&&!isHostPort){
      const schemeMatch=value.match(/^(https?:\/\/)(.*)$/i);
      const scheme=schemeMatch?schemeMatch[1].toLowerCase():'https://';
      const rest=schemeMatch?schemeMatch[2]:value;
      const splitIdx=rest.search(/[/?#]/);
      const host=splitIdx>=0?rest.slice(0,splitIdx):rest;
      const tail=splitIdx>=0?rest.slice(splitIdx):'';
      const bareHost=host.replace(/^www\./i,'');
      if(bareHost&&bareHost.toLowerCase()!=='localhost'&&!/[.:]/.test(bareHost)){
        const completed=deckWebsiteNorm(scheme+host+'.com'+tail);
        if(completed)return completed;
      }
    }
    if(!/\s/.test(value)&&(isHostPort||/[.:]/.test(value)||value.toLowerCase()==='localhost'))return deckWebsiteNorm(value);
    return deckWebsiteSearchUrl(value);
  }
  function deckWebsiteMenu(root,w,find,url){
    const button=root.querySelector('[data-web-action="more"]'),rect=button.getBoundingClientRect();
    const run=action=>()=>w._wbAction({action,url});
    const emptySlotIdx=typeof deckVisibleEmptySlots==='function'?deckVisibleEmptySlots()[0]:-1;
    const items=[
      {key:'navStart',icon:'plus',label:'New browser in empty slot',run:()=>{const i=slots.findIndex((s,k)=>!s&&frames[k]?.getBoundingClientRect().width);if(i>=0)deckWebsiteBlank(i);else if(typeof deckOpenInNewSlot==='function')deckOpenInNewSlot('about:blank',{website:true,forceNew:true});else deckToast('No empty slots.','info');}},
      {icon:'home',label:'Home / blank page',run:()=>w.loadURL('about:blank').catch(()=>{})},
      ...(Number.isInteger(emptySlotIdx)&&emptySlotIdx>=0?[{icon:'play',label:'Open in empty slot (Slot '+(emptySlotIdx+1)+')',run:run('empty-slot')}]:[]),
      {icon:'grid',label:'Open in new slot',run:run('new-slot')},
      {key:'queue',icon:'queue',label:'Add page to Media queue',run:run('queue')},
      {icon:'folder',label:'Add page to Media library',run:run('library')},
      {icon:'star',label:'Favorite page',run:run('favorite')},
      {key:'find',icon:'search',label:'Find in page',shortcut:'Ctrl+F',run:find},
      {key:'zoomIn',icon:'zoomIn',label:'Zoom in',shortcut:'Ctrl++',run:()=>{let z=1;try{z=w.getZoomFactor();} catch (_e) { deckDebugCatch('243-browser-tools', _e); }deckWebsiteCommand(w,'zoom',{factor:Math.min(3,z+.1)});}},
      {key:'zoomOut',icon:'zoomOut',label:'Zoom out',shortcut:'Ctrl+−',run:()=>{let z=1;try{z=w.getZoomFactor();} catch (_e) { deckDebugCatch('243-browser-tools', _e); }deckWebsiteCommand(w,'zoom',{factor:Math.max(.5,z-.1)});}},
      {key:'zoomReset',icon:'refresh',label:'Reset zoom ('+Math.round((()=>{try{return w.getZoomFactor();}catch(_){return 1;}})()*100)+'%)',shortcut:'Ctrl+0',run:()=>deckWebsiteCommand(w,'zoom',{factor:1})},
      {key:'capture',icon:'camera',label:'Screenshot and annotate…',run:()=>deckWebsiteCapture(w)},
      {icon:'crop',label:'Capture an element…',run:()=>deckWebsiteCapture(w,true)},
      {key:'reload',icon:'refresh',label:'Reload without cache',shortcut:'Ctrl+Shift+R',run:()=>deckWebsiteCommand(w,'reload-clean')},
      {icon:'download',label:'Save page…',run:async()=>{const res=await deckWebsiteCommand(w,'save-page');if(res&&res.ok&&typeof deckToast==='function')deckToast('Page saved.','ok');}},
      {icon:'code',label:'View page source',run:()=>deckWebsiteCommand(w,'view-source')},
      {icon:'trash',label:'Clear site data',run:async()=>{const res=await deckWebsiteCommand(w,'clear-site-data');if(res&&res.ok&&typeof deckToast==='function')deckToast('Cleared site data for '+(res.origin||'this site')+'.','ok');}},
      {icon:'code',label:'Open DevTools',run:()=>deckWebsiteCommand(w,'devtools')},
      {icon:'text',label:'Print page…',shortcut:'Ctrl+P',run:()=>deckWebsiteCommand(w,'print')},
      {icon:'film',label:'Play video from this page',run:run('video')},
      {key:'copy',icon:'copy',label:'Copy page address',run:run('copy')},
      {icon:'window',label:'Open in browser',run:run('external')}
    ];
    const menu=xfMenu(rect.right-304,rect.bottom+6,null,items);
    menu.classList.add('website-menu');
    menu._anchor=button;menu._openedEpoch=Date.now();
    menu.querySelectorAll('.ctx-item').forEach((b,k)=>{
      const item=items[k];
      b.dataset.noTooltip='';
      b.innerHTML=deckIcon(item.icon)+'<span></span>';b.querySelector('span').textContent=item.label;b.setAttribute('aria-label',item.label);
      if(item.shortcut){const key=document.createElement('em');key.textContent=item.shortcut;b.append(key);}
    });
    // T3's reference keeps zoom controls together and leaves the menu open
    // while changing zoom. Use a group, never interactive buttons nested in
    // another menuitem/button.
    const buttons=[...menu.querySelectorAll('.ctx-item')],byKey=key=>buttons[items.findIndex(it=>it.key===key)];
    const zoomRow=document.createElement('div');
    zoomRow.className='website-zoom-row';zoomRow.setAttribute('role','group');zoomRow.setAttribute('aria-label','Page zoom');
    zoomRow.innerHTML='<span>Zoom</span><div><button type="button" data-no-tooltip aria-label="Zoom out">'+deckIcon('zoomOut')+'</button><output aria-live="polite"></output><button type="button" data-no-tooltip aria-label="Zoom in">'+deckIcon('zoomIn')+'</button><button type="button" data-no-tooltip class="website-zoom-reset" aria-label="Reset zoom">'+deckIcon('refresh')+'</button></div>';
    const zoomButtons=[...zoomRow.querySelectorAll('button')],zoomValue=zoomRow.querySelector('output');let zoomBusy=false;
    function paintZoom(){const factor=w.getZoomFactor();zoomValue.textContent=Math.round(factor*100)+'%';zoomButtons[0].disabled=zoomBusy||factor<=.5;zoomButtons[1].disabled=zoomBusy||factor>=3;zoomButtons[2].disabled=zoomBusy||Math.abs(factor-1)<.001;}
    zoomButtons.forEach((button,k)=>button.addEventListener('click',async e=>{e.stopPropagation();if(zoomBusy)return;zoomBusy=true;paintZoom();try{const factor=k===2?1:Math.max(.5,Math.min(3,w.getZoomFactor()+(k===0?-.1:.1)));const result=await deckWebsiteCommand(w,'zoom',{factor});if(!result?.ok)zoomValue.textContent='Unavailable';}finally{zoomBusy=false;if(menu.isConnected&&w.isConnected)paintZoom();}}));
    const zoomInBtn=byKey('zoomIn'),zoomOutBtn=byKey('zoomOut'),zoomResetBtn=byKey('zoomReset');
    if(zoomInBtn)zoomInBtn.before(zoomRow);
    [zoomInBtn,zoomOutBtn,zoomResetBtn].forEach(b=>b&&b.remove());
    paintZoom();
    const addSec=(before,label)=>{if(!before)return;const h=document.createElement('div');h.className='website-menu-sec';h.textContent=label;before.before(h);};
    addSec(byKey('navStart'),'Slots & Navigation');
    addSec(byKey('queue'),'Collections');
    addSec(byKey('find'),'View & Capture');
    addSec(byKey('reload'),'Page Tools');
    addSec(byKey('copy'),'Share & Open');
    const profile=document.createElement('div'),partition=w.getAttribute('partition')||'';profile.className='website-profile';profile.textContent='Profile: '+(partition==='persist:web'?'Shared browser':partition.startsWith('persist:')?'Separate browser':'Private browser');menu.append(profile);
    const position=()=>{const r=menu.getBoundingClientRect();menu.style.left=Math.max(6,Math.min(innerWidth-r.width-6,rect.right-r.width))+'px';menu.style.top=Math.max(6,Math.min(innerHeight-r.height-6,rect.bottom+6))+'px';};position();
    menu.addEventListener('keydown',e=>{const zoom=zoomRow.contains(e.target);if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&!(zoom&&['ArrowLeft','ArrowRight'].includes(e.key)))return;const keys=[...menu.querySelectorAll('.ctx-item, .website-zoom-row button')].filter(b=>!b.disabled),i=keys.indexOf(document.activeElement);e.preventDefault();e.stopImmediatePropagation();keys[e.key==='Home'?0:e.key==='End'?keys.length-1:(i+(e.key==='ArrowDown'||e.key==='ArrowRight'?1:-1)+keys.length)%keys.length]?.focus();},true);
    menu.addEventListener('keydown',e=>{if(e.key==='Escape')button.focus();});
    button.setAttribute('aria-expanded','true');
    const observer=new MutationObserver(()=>{if(!menu.isConnected){button.setAttribute('aria-expanded','false');observer.disconnect();}else if(!root.isConnected){xfMenuClose();observer.disconnect();}});observer.observe(document.body,{childList:true,subtree:true});
  }
  async function deckWebsiteCapture(w,element=false){
    if(element){deckToast('Click an element to capture it. Escape cancels.','info');w.focus();}
    const result=await deckWebsiteCommand(w,element?'capture-element':'capture');
    if(!w.isConnected)return;
    if(result?.ok&&result.image)deckWebsiteAnnotate(w,result.image);
    else if(!result?.cancelled)deckToast('Screenshot unavailable. Try again after the page loads.','info');
  }
  function deckWebsiteAnnotate(w,source){
    const body=msModal('websiteCapture','<h2>Screenshot</h2><div class="web-capture-tools" role="toolbar" aria-label="Annotation tools"><label>Tool <select aria-label="Drawing tool"><option value="pen">Draw</option><option value="rect">Highlight element</option><option value="arrow">Arrow</option><option value="text">Text</option></select></label><label>Color <input type="color" value="#ed4956" aria-label="Drawing color"></label><label>Width <input type="number" min="1" max="24" value="3" aria-label="Line width"></label><input type="text" placeholder="Annotation text" aria-label="Annotation text"><button type="button" data-capture="undo">Undo</button><button type="button" data-capture="clear">Clear drawings</button></div><div class="web-capture-scroll"><canvas tabindex="0" aria-label="Screenshot annotation canvas; use the text tool and click to add a label"></canvas></div><div class="actions"><span role="status"></span><button type="button" data-capture="close">Close</button><button type="button" class="primary" data-capture="save">Save PNG…</button></div>','ms-modal');
    const canvas=body.querySelector('canvas'),ctx=canvas.getContext('2d'),image=new Image(),marks=[];let draft=null,saving=false;
    const tool=body.querySelector('select'),color=body.querySelector('[type=color]'),width=body.querySelector('[type=number]'),text=body.querySelector('[type=text]'),status=body.querySelector('[role=status]');
    const point=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};};
    function paint(){
      ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
      for(const m of [...marks,...(draft?[draft]:[])]){
        const a=m.points[0],b=m.points.at(-1);ctx.strokeStyle=m.color;ctx.fillStyle=m.color;ctx.lineWidth=m.width;ctx.lineCap='round';ctx.lineJoin='round';
        if(m.tool==='text'){ctx.font=Math.max(18,m.width*6)+'px sans-serif';ctx.fillText(m.text,a.x,a.y);}
        else if(m.tool==='rect')ctx.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);
        else {ctx.beginPath();ctx.moveTo(a.x,a.y);for(const p of m.points)ctx.lineTo(p.x,p.y);ctx.stroke();if(m.tool==='arrow'){const angle=Math.atan2(b.y-a.y,b.x-a.x),len=Math.max(12,m.width*4);ctx.beginPath();ctx.moveTo(b.x-len*Math.cos(angle-.5),b.y-len*Math.sin(angle-.5));ctx.lineTo(b.x,b.y);ctx.lineTo(b.x-len*Math.cos(angle+.5),b.y-len*Math.sin(angle+.5));ctx.stroke();}}
      }
      body.querySelector('[data-capture=undo]').disabled=!marks.length;
    }
    image.onload=()=>{if(!body.isConnected)return;canvas.width=image.width;canvas.height=image.height;paint();canvas.focus({preventScroll:true});};image.src=source;
    canvas.addEventListener('pointerdown',e=>{if(e.button!==0||!image.complete||saving)return;e.preventDefault();canvas.setPointerCapture(e.pointerId);draft={tool:tool.value,color:color.value,width:Math.max(1,Math.min(24,+width.value||3)),text:text.value.slice(0,500),points:[point(e)]};paint();});
    canvas.addEventListener('pointermove',e=>{if(!draft)return;const p=point(e);if(draft.tool==='pen')draft.points.push(p);else draft.points=[draft.points[0],p];paint();});
    canvas.addEventListener('pointerup',()=>{if(draft){marks.push(draft);draft=null;paint();}});
    canvas.addEventListener('pointercancel',()=>{draft=null;paint();});
    body.querySelector('[data-capture=undo]').onclick=()=>{marks.pop();paint();};body.querySelector('[data-capture=clear]').onclick=()=>{marks.length=0;draft=null;paint();};
    body.querySelector('[data-capture=close]').onclick=()=>body.remove();
    body.querySelector('[data-capture=save]').onclick=async e=>{if(saving||!image.complete)return;saving=true;e.target.disabled=true;try{const result=await deckWebsiteCommand(w,'save-capture',{image:canvas.toDataURL('image/png')});status.textContent=result?.ok?'Screenshot saved.':result?.cancelled?'Save cancelled.':result?.error||'Could not save. Try again.';}catch(_){status.textContent='Could not save. Try again.';}finally{saving=false;e.target.disabled=false;}};
  }
  document.addEventListener('contextmenu',e=>{
    const box=e.target.closest?.('.dk-empty');if(!box||e.target.closest('.dk-home-card'))return;
    e.preventDefault();e.stopImmediatePropagation();const i=+box.dataset.slot;
    xfMenu(e.clientX,e.clientY,'Empty slot '+(i+1),[{label:'Open integrated browser',run:()=>deckWebsiteBlank(i)},{label:'Recent and favorites',run:()=>cvRecentMenu(i,box)}]);
  },true);
  Object.assign(window.__deck25,{websiteBlank:deckWebsiteBlank,websiteCapture:deckWebsiteCapture,websiteAddress:deckWebsiteAddress});
