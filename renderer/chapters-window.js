  'use strict';
  const root=document.getElementById('chaptersModal'),list=root.querySelector('.cp-list'),search=document.getElementById('chaptersSearch'),actions=root.querySelector('.actions');
  // Chapter card height: one slider in this window, persisted for the app's origin.
  const heightInput=document.getElementById('chapterRowHeight'),heightValue=document.getElementById('chapterRowHeightValue');
  const HEIGHT_KEY='deck_chapter_row_height_v1',HEIGHT_MIN=72,HEIGHT_MAX=240,HEIGHT_DEFAULT=128;
  const clampHeight=value=>{const n=Math.round(Number(value)/4)*4;return Number.isFinite(n)&&n>0?Math.max(HEIGHT_MIN,Math.min(HEIGHT_MAX,n)):HEIGHT_DEFAULT;};
  let desiredHeight=HEIGHT_DEFAULT;
  // Never let one card outgrow the visible list: short windows keep a whole
  // row reachable (and scrollable), tall ones honour the slider exactly.
  function fitHeight(){const max=list.clientHeight>0?Math.max(56,list.clientHeight-2):desiredHeight;const height=Math.min(desiredHeight,max);root.style.setProperty('--cp-row-h',height+'px');return height;}
  function applyHeight(value){desiredHeight=clampHeight(value);heightInput.value=String(desiredHeight);heightValue.textContent=desiredHeight+' px';return fitHeight();}
  let rowHeight=HEIGHT_DEFAULT;try{const saved=localStorage.getItem(HEIGHT_KEY);if(saved!=null)rowHeight=clampHeight(saved);}catch(_){}
  applyHeight(rowHeight);
  heightInput.addEventListener('input',()=>{applyHeight(heightInput.value);try{localStorage.setItem(HEIGHT_KEY,String(desiredHeight));}catch(_){}});
  new ResizeObserver(fitHeight).observe(list);
  let token='',lastList='',lastActions='',sourceSearch='',editing=false,pendingKey=null,feedbackUntil=0,searchTimer,scrollTimer;
  const send=(action,value={})=>window.chapterWindow.action({action,token,...value});
  function safeHTML(html){const template=document.createElement('template');template.innerHTML=String(html||'');template.content.querySelectorAll('script,iframe,webview,object,embed,link,style').forEach(el=>el.remove());for(const el of template.content.querySelectorAll('*'))for(const attr of [...el.attributes])if(/^on/i.test(attr.name))el.removeAttribute(attr.name);return template.content;}
  function paint(state){
    if(!state)return;const changed=token!==state.token;token=state.token;
    for(const [name,value]of Object.entries(state.theme||{}))if(/^--[\w-]+$/.test(name))document.documentElement.style.setProperty(name,value);
    root.querySelector('.cp-video-title').textContent=state.title||'Chapters';root.querySelector('.cp-video-meta').textContent=state.meta||'';root.querySelector('.cp-count').textContent=state.count||'';if(changed||Date.now()>feedbackUntil)root.querySelector('.cp-status').textContent=state.status||'';
    if(changed){editing=false;pendingKey=null;clearTimeout(searchTimer);clearTimeout(scrollTimer);}if(search.value===(state.search||''))editing=false;if(!editing)search.value=state.search||'';sourceSearch=state.search||'';list.inert=editing;list.setAttribute('aria-busy',String(editing));
    if(state.list!==lastList){const top=changed?0:list.scrollTop,focus=document.activeElement?.closest('.cp-row')?.dataset.t;list.replaceChildren(safeHTML(state.list));lastList=state.list;list.scrollTop=top;if(focus&&!changed)[...list.querySelectorAll('.cp-row')].find(row=>row.dataset.t===focus)?.focus({preventScroll:true});}
    if(state.actions!==lastActions){actions.replaceChildren(safeHTML(state.actions));lastActions=state.actions;for(const button of actions.querySelectorAll('button')){const name=button.getAttribute('aria-label')||button.title||button.textContent;button.setAttribute('aria-label',name);button.title=name;const icon=button.querySelector('svg');button.replaceChildren(icon||document.createTextNode(({current:'◎',previews:'▧',chapters:'↻',copy:'⧉',close:'×'})[button.dataset.cpAction]||'•'));}}
    if(state.reveal!=null){const row=[...list.querySelectorAll('.cp-row')].find(row=>Number(row.dataset.t)===state.reveal);row?.scrollIntoView({block:'center'});row?.focus({preventScroll:true});}
    if(pendingKey&&!editing&&pendingKey.value===sourceSearch){const pending=pendingKey;pendingKey=null;const first=list.querySelector('.cp-row');if(pending.key==='Enter')first?.click();else first?.focus();}
  }
  search.addEventListener('input',()=>{editing=true;list.inert=true;list.setAttribute('aria-busy','true');clearTimeout(searchTimer);searchTimer=setTimeout(()=>send('search',{value:search.value}),100);});
  search.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='Enter'){event.preventDefault();clearTimeout(searchTimer);if(sourceSearch===search.value&&!editing){const row=list.querySelector('.cp-row');if(event.key==='Enter')row?.click();else row?.focus();}else{pendingKey={key:event.key,value:search.value};send('search',{value:search.value});}}});
  list.addEventListener('click',event=>{const row=event.target.closest('.cp-row');if(row&&!row.disabled)send('seek',{t:Number(row.dataset.t)});});
  function visibleTimes(){const b=list.getBoundingClientRect(),out=[];for(const row of list.querySelectorAll('.cp-row')){const r=row.getBoundingClientRect();if(r.bottom>=b.top-160&&r.top<=b.bottom+160)out.push(Number(row.dataset.t));}return out.slice(0,24);}
  list.addEventListener('scroll',()=>{clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{const max=Math.max(0,list.scrollHeight-list.clientHeight);send('scroll',{top:list.scrollTop,ratio:max>0?list.scrollTop/max:0,visible:visibleTimes()});},80);},{passive:true});
  list.addEventListener('keydown',event=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;const rows=[...list.querySelectorAll('.cp-row')],index=rows.indexOf(document.activeElement);if(index<0)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,index+(event.key==='ArrowDown'?1:-1)));rows[next].focus();});
  actions.addEventListener('click',async event=>{const button=event.target.closest('button');if(!button||button.disabled)return;const action=button.dataset.cpAction;if(action==='close')window.chapterWindow.close();else if(action==='copy'){const result=await window.chapterWindow.copy(token);feedbackUntil=Date.now()+2500;root.querySelector('.cp-status').textContent=result.ok?'Chapters copied.':'Could not copy chapters.';}else if(action)send(action);});
  document.getElementById('chapterDock').onclick=()=>window.chapterWindow.close('dock');document.getElementById('chapterClose').onclick=()=>window.chapterWindow.close();
  document.addEventListener('keydown',event=>{if(event.key!=='Escape')return;if(document.activeElement===search){if(search.value){search.value='';editing=false;clearTimeout(searchTimer);send('search',{value:''});}else search.blur();return;}window.chapterWindow.close();});
  window.chapterWindow.onUpdate(paint);window.chapterWindow.state().then(paint);
